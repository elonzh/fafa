import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { FaFaError } from "@fafa/domain";

export interface WechatCredential {
  appId: string;
  appSecret: string;
}

export interface CachedAccessToken {
  accessToken: string;
  expiresAt: number;
}

export interface TokenStore {
  get(appId: string): Promise<CachedAccessToken | undefined>;
  set(appId: string, token: CachedAccessToken): Promise<void>;
  remove(appId: string): Promise<void>;
}

export interface WechatDraftArticle {
  title: string;
  author?: string;
  digest?: string;
  content: string;
  contentSourceUrl?: string;
  thumbMediaId: string;
  needOpenComment: boolean;
  onlyFansCanComment: boolean;
}

export interface WechatUploadResult {
  mediaId: string;
  url: string;
}

export interface WechatCapabilityProbe {
  ok: boolean;
  draftApi: boolean;
  checkedAt: string;
}

export interface WechatDraftClient {
  probe(credential: WechatCredential): Promise<WechatCapabilityProbe>;
  uploadImage(
    credential: WechatCredential,
    image: { bytes: Uint8Array; filename: string; mimeType: string },
  ): Promise<WechatUploadResult>;
  createDraft(credential: WechatCredential, article: WechatDraftArticle): Promise<string>;
  updateDraft(credential: WechatCredential, mediaId: string, article: WechatDraftArticle): Promise<void>;
}

interface WechatErrorResponse {
  errcode?: number;
  errmsg?: string;
}

interface TokenResponse extends WechatErrorResponse {
  access_token?: string;
  expires_in?: number;
}

const API_ORIGIN = "https://api.weixin.qq.com";
const TOKEN_SAFETY_WINDOW_MS = 5 * 60 * 1000;

function apiError(action: string, response: WechatErrorResponse): FaFaError {
  return new FaFaError(
    "WECHAT_API_ERROR",
    `WeChat ${action} failed${response.errcode === undefined ? "" : ` (${response.errcode})`}: ${response.errmsg ?? "unknown error"}`,
    { action, errcode: response.errcode, errmsg: response.errmsg },
  );
}

function assertWechatSuccess(action: string, response: WechatErrorResponse): void {
  if (response.errcode !== undefined && response.errcode !== 0) throw apiError(action, response);
}

function normalizeWechatImageUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new FaFaError("WECHAT_API_ERROR", "WeChat image upload returned an invalid URL");
  }
  if (url.protocol === "http:") url.protocol = "https:";
  if (url.protocol !== "https:") {
    throw new FaFaError("WECHAT_API_ERROR", "WeChat image upload returned an unsafe URL");
  }
  return url.toString();
}

async function readJson(response: Response, action: string): Promise<Record<string, unknown>> {
  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new FaFaError("WECHAT_API_ERROR", `WeChat ${action} returned invalid JSON`, {
      status: response.status,
    });
  }
  if (!response.ok) {
    const payload = result as WechatErrorResponse;
    throw apiError(action, payload);
  }
  return result as Record<string, unknown>;
}

export class MemoryTokenStore implements TokenStore {
  private readonly values = new Map<string, CachedAccessToken>();

  async get(appId: string): Promise<CachedAccessToken | undefined> {
    return this.values.get(appId);
  }

  async set(appId: string, token: CachedAccessToken): Promise<void> {
    this.values.set(appId, token);
  }

  async remove(appId: string): Promise<void> {
    this.values.delete(appId);
  }
}

export class JsonTokenStore implements TokenStore {
  private readonly path: string;

  constructor(home: string) {
    this.path = join(home, "tokens.json");
  }

  private async read(): Promise<Record<string, CachedAccessToken>> {
    try {
      return JSON.parse(await readFile(this.path, "utf8")) as Record<string, CachedAccessToken>;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw error;
    }
  }

  private async write(tokens: Record<string, CachedAccessToken>): Promise<void> {
    const directory = dirname(this.path);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const temporary = `${this.path}.${process.pid}.tmp`;
    await writeFile(temporary, `${JSON.stringify(tokens, null, 2)}\n`, { mode: 0o600 });
    await rename(temporary, this.path);
  }

  async get(appId: string): Promise<CachedAccessToken | undefined> {
    return (await this.read())[appId];
  }

  async set(appId: string, token: CachedAccessToken): Promise<void> {
    await this.write({ ...(await this.read()), [appId]: token });
  }

  async remove(appId: string): Promise<void> {
    const tokens = await this.read();
    delete tokens[appId];
    await this.write(tokens);
  }
}

export class WechatClient implements WechatDraftClient {
  constructor(
    private readonly tokenStore: TokenStore,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  private async token(credential: WechatCredential): Promise<string> {
    const cached = await this.tokenStore.get(credential.appId);
    if (cached && cached.expiresAt - TOKEN_SAFETY_WINDOW_MS > Date.now()) return cached.accessToken;

    const url = new URL("/cgi-bin/token", API_ORIGIN);
    url.searchParams.set("grant_type", "client_credential");
    url.searchParams.set("appid", credential.appId);
    url.searchParams.set("secret", credential.appSecret);
    const result = (await readJson(await this.fetcher(url), "access token")) as TokenResponse;
    assertWechatSuccess("access token", result);
    if (!result.access_token || !result.expires_in) {
      throw new FaFaError("WECHAT_API_ERROR", "WeChat access token response is incomplete");
    }
    await this.tokenStore.set(credential.appId, {
      accessToken: result.access_token,
      expiresAt: Date.now() + result.expires_in * 1000,
    });
    return result.access_token;
  }

  private async endpoint(path: string, credential: WechatCredential): Promise<URL> {
    const url = new URL(path, API_ORIGIN);
    url.searchParams.set("access_token", await this.token(credential));
    return url;
  }

  async probe(credential: WechatCredential): Promise<WechatCapabilityProbe> {
    const url = await this.endpoint("/cgi-bin/draft/batchget", credential);
    const response = await this.fetcher(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ offset: 0, count: 1, no_content: 1 }),
    });
    const result = (await readJson(response, "draft capability probe")) as WechatErrorResponse;
    assertWechatSuccess("draft capability probe", result);
    return { ok: true, draftApi: true, checkedAt: new Date().toISOString() };
  }

  async uploadImage(
    credential: WechatCredential,
    image: { bytes: Uint8Array; filename: string; mimeType: string },
  ): Promise<WechatUploadResult> {
    const url = await this.endpoint("/cgi-bin/material/add_material", credential);
    url.searchParams.set("type", "image");
    const form = new FormData();
    const blobBytes = new Uint8Array(image.bytes.byteLength);
    blobBytes.set(image.bytes);
    form.set("media", new Blob([blobBytes.buffer], { type: image.mimeType }), image.filename);
    const response = (await readJson(
      await this.fetcher(url, { method: "POST", body: form }),
      "image upload",
    )) as (WechatErrorResponse & { media_id?: string; url?: string }) | undefined;
    if (!response) throw new FaFaError("WECHAT_API_ERROR", "WeChat image upload response is empty");
    assertWechatSuccess("image upload", response);
    if (!response.media_id || !response.url) {
      throw new FaFaError("WECHAT_API_ERROR", "WeChat image upload response is incomplete");
    }
    return { mediaId: response.media_id, url: normalizeWechatImageUrl(response.url) };
  }

  async createDraft(credential: WechatCredential, article: WechatDraftArticle): Promise<string> {
    const url = await this.endpoint("/cgi-bin/draft/add", credential);
    const result = (await readJson(
      await this.fetcher(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ articles: [toWechatArticle(article)] }),
      }),
      "draft create",
    )) as WechatErrorResponse & { media_id?: string };
    assertWechatSuccess("draft create", result);
    if (!result.media_id)
      throw new FaFaError("WECHAT_API_ERROR", "WeChat draft create response has no media_id");
    return result.media_id;
  }

  async updateDraft(
    credential: WechatCredential,
    mediaId: string,
    article: WechatDraftArticle,
  ): Promise<void> {
    const url = await this.endpoint("/cgi-bin/draft/update", credential);
    const result = (await readJson(
      await this.fetcher(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ media_id: mediaId, index: 0, articles: toWechatArticle(article) }),
      }),
      "draft update",
    )) as WechatErrorResponse;
    assertWechatSuccess("draft update", result);
  }

  async deleteDraft(credential: WechatCredential, mediaId: string): Promise<void> {
    const url = await this.endpoint("/cgi-bin/draft/delete", credential);
    const result = (await readJson(
      await this.fetcher(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ media_id: mediaId }),
      }),
      "draft delete",
    )) as WechatErrorResponse;
    assertWechatSuccess("draft delete", result);
  }

  async deleteMaterial(credential: WechatCredential, mediaId: string): Promise<void> {
    const url = await this.endpoint("/cgi-bin/material/del_material", credential);
    const result = (await readJson(
      await this.fetcher(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ media_id: mediaId }),
      }),
      "material delete",
    )) as WechatErrorResponse;
    assertWechatSuccess("material delete", result);
  }
}

function toWechatArticle(article: WechatDraftArticle): Record<string, unknown> {
  return {
    title: article.title,
    content: article.content,
    thumb_media_id: article.thumbMediaId,
    need_open_comment: article.needOpenComment ? 1 : 0,
    only_fans_can_comment: article.onlyFansCanComment ? 1 : 0,
    ...(article.author ? { author: article.author } : {}),
    ...(article.digest ? { digest: article.digest } : {}),
    ...(article.contentSourceUrl ? { content_source_url: article.contentSourceUrl } : {}),
  };
}

export function createDefaultWechatClient(home: string): WechatClient {
  return new WechatClient(new JsonTokenStore(home));
}
