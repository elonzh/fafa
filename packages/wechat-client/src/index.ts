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

export interface WechatArticleImageUploadResult {
  url: string;
}

export interface WechatPermanentImageUploadResult extends WechatArticleImageUploadResult {
  mediaId: string;
}

export interface WechatCapabilityProbe {
  ok: boolean;
  draftApi: boolean;
  checkedAt: string;
}

export interface WechatDraftClient {
  probeDraftCapability(credential: WechatCredential): Promise<WechatCapabilityProbe>;
  uploadArticleImage(
    credential: WechatCredential,
    image: { bytes: Uint8Array; filename: string; mimeType: string },
  ): Promise<WechatArticleImageUploadResult>;
  uploadPermanentImage(
    credential: WechatCredential,
    image: { bytes: Uint8Array; filename: string; mimeType: string },
  ): Promise<WechatPermanentImageUploadResult>;
  createDraft(credential: WechatCredential, article: WechatDraftArticle): Promise<string>;
  updateDraft(credential: WechatCredential, mediaId: string, article: WechatDraftArticle): Promise<void>;
}

export interface WechatApiErrorDetails {
  action?: string;
  errcode?: number;
  errmsg?: string;
  status?: number;
  uncertain?: boolean;
}

export interface WechatClientOptions {
  timeoutMs?: number;
}

export class WechatApiError extends Error {
  readonly action: string | undefined;
  readonly errcode: number | undefined;
  readonly errmsg: string | undefined;
  readonly status: number | undefined;
  readonly uncertain: boolean | undefined;

  constructor(message: string, details: WechatApiErrorDetails = {}) {
    super(message);
    this.name = "WechatApiError";
    this.action = details.action;
    this.errcode = details.errcode;
    this.errmsg = details.errmsg;
    this.status = details.status;
    this.uncertain = details.uncertain;
  }
}

interface WechatErrorResponse {
  errcode?: number;
  errmsg?: string;
}

const API_ORIGIN = "https://api.weixin.qq.com";
const TOKEN_SAFETY_WINDOW_MS = 5 * 60 * 1000;
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const TOKEN_INVALID_ERRCODES = new Set([40001, 40014, 42001]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseErrorResponse(record: Record<string, unknown>): WechatErrorResponse {
  const errcode =
    typeof record.errcode === "number" && Number.isFinite(record.errcode) ? record.errcode : undefined;
  const errmsg = typeof record.errmsg === "string" ? record.errmsg : undefined;
  return {
    ...(errcode === undefined ? {} : { errcode }),
    ...(errmsg === undefined ? {} : { errmsg }),
  };
}

function sanitizeErrorText(text: string): string {
  return text.replaceAll(/(access_token|secret)=[^&\s"']+/gi, "$1=***");
}

function apiError(action: string, response: WechatErrorResponse, status?: number): WechatApiError {
  return new WechatApiError(
    `WeChat ${action} failed${response.errcode === undefined ? "" : ` (${response.errcode})`}: ${response.errmsg ?? "unknown error"}`,
    {
      action,
      ...(response.errcode === undefined ? {} : { errcode: response.errcode }),
      ...(response.errmsg === undefined ? {} : { errmsg: response.errmsg }),
      ...(status === undefined ? {} : { status }),
    },
  );
}

function assertWechatSuccess(action: string, record: Record<string, unknown>): void {
  const parsed = parseErrorResponse(record);
  if (parsed.errcode !== undefined && parsed.errcode !== 0) throw apiError(action, parsed);
}

function isTokenInvalidError(error: unknown): boolean {
  return (
    error instanceof WechatApiError &&
    error.errcode !== undefined &&
    TOKEN_INVALID_ERRCODES.has(error.errcode)
  );
}

function normalizeWechatImageUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new WechatApiError("WeChat image upload returned an invalid URL", {
      action: "image upload",
    });
  }
  if (url.protocol === "http:") url.protocol = "https:";
  if (url.protocol !== "https:") {
    throw new WechatApiError("WeChat image upload returned an unsafe URL", {
      action: "image upload",
    });
  }
  return url.toString();
}

async function readJson(
  response: Response,
  action: string,
  uncertainOnInvalid = false,
): Promise<Record<string, unknown>> {
  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new WechatApiError(`WeChat ${action} returned invalid JSON`, {
      action,
      status: response.status,
      ...(uncertainOnInvalid ? { uncertain: true } : {}),
    });
  }
  if (!isPlainRecord(result)) {
    throw new WechatApiError(`WeChat ${action} returned a non-object JSON payload`, {
      action,
      status: response.status,
      ...(uncertainOnInvalid ? { uncertain: true } : {}),
    });
  }
  if (!response.ok) {
    throw apiError(action, parseErrorResponse(result), response.status);
  }
  return result;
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

export class WechatOfficialAccountClient implements WechatDraftClient {
  private readonly timeoutMs: number;
  private readonly pendingTokenRefreshes = new Map<string, Promise<string>>();

  constructor(
    private readonly tokenStore: TokenStore,
    private readonly fetcher: typeof fetch = fetch,
    options: WechatClientOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  }

  private async request(
    url: URL,
    action: string,
    init: RequestInit = {},
    uncertainOnTransport = false,
  ): Promise<Response> {
    try {
      return await this.fetcher(url, {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const detail =
        error instanceof Error ? sanitizeErrorText(error.message) : sanitizeErrorText(String(error));
      const timedOut =
        error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      throw new WechatApiError(
        timedOut
          ? `WeChat ${action} timed out after ${this.timeoutMs}ms`
          : `WeChat ${action} transport error: ${detail}`,
        {
          action,
          ...(uncertainOnTransport ? { uncertain: true } : {}),
        },
      );
    }
  }

  private async token(credential: WechatCredential, forceRefresh = false): Promise<string> {
    if (!forceRefresh) {
      const cached = await this.tokenStore.get(credential.appId);
      if (cached && cached.expiresAt - TOKEN_SAFETY_WINDOW_MS > Date.now()) return cached.accessToken;
    }

    const inFlight = this.pendingTokenRefreshes.get(credential.appId);
    if (inFlight) return inFlight;

    const refreshPromise = (async () => {
      const url = new URL("/cgi-bin/token", API_ORIGIN);
      url.searchParams.set("grant_type", "client_credential");
      url.searchParams.set("appid", credential.appId);
      url.searchParams.set("secret", credential.appSecret);
      const response = await this.request(url, "access token");
      const result = await readJson(response, "access token");
      assertWechatSuccess("access token", result);
      const accessToken =
        typeof result.access_token === "string" && result.access_token.length > 0
          ? result.access_token
          : undefined;
      const expiresIn =
        typeof result.expires_in === "number" && Number.isFinite(result.expires_in) && result.expires_in > 0
          ? result.expires_in
          : undefined;
      if (!accessToken || !expiresIn) {
        throw new WechatApiError("WeChat access token response is incomplete", {
          action: "access token",
        });
      }
      await this.tokenStore.set(credential.appId, {
        accessToken,
        expiresAt: Date.now() + expiresIn * 1000,
      });
      return accessToken;
    })();

    this.pendingTokenRefreshes.set(credential.appId, refreshPromise);
    try {
      return await refreshPromise;
    } finally {
      if (this.pendingTokenRefreshes.get(credential.appId) === refreshPromise) {
        this.pendingTokenRefreshes.delete(credential.appId);
      }
    }
  }

  private async endpoint(path: string, credential: WechatCredential, forceRefresh = false): Promise<URL> {
    const url = new URL(path, API_ORIGIN);
    url.searchParams.set("access_token", await this.token(credential, forceRefresh));
    return url;
  }

  private async withTokenRetry<T>(
    credential: WechatCredential,
    operation: (forceRefresh: boolean) => Promise<T>,
  ): Promise<T> {
    try {
      return await operation(false);
    } catch (error) {
      if (!isTokenInvalidError(error)) throw error;
      await this.tokenStore.remove(credential.appId);
      return operation(true);
    }
  }

  async probeDraftCapability(credential: WechatCredential): Promise<WechatCapabilityProbe> {
    return this.withTokenRetry(credential, async (forceRefresh) => {
      const url = await this.endpoint("/cgi-bin/draft/batchget", credential, forceRefresh);
      const response = await this.request(url, "draft capability probe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ offset: 0, count: 1, no_content: 1 }),
      });
      const result = await readJson(response, "draft capability probe");
      assertWechatSuccess("draft capability probe", result);
      return { ok: true, draftApi: true, checkedAt: new Date().toISOString() };
    });
  }

  async uploadArticleImage(
    credential: WechatCredential,
    image: { bytes: Uint8Array; filename: string; mimeType: string },
  ): Promise<WechatArticleImageUploadResult> {
    return this.withTokenRetry(credential, async (forceRefresh) => {
      const url = await this.endpoint("/cgi-bin/media/uploadimg", credential, forceRefresh);
      const form = new FormData();
      const blobBytes = new Uint8Array(image.bytes.byteLength);
      blobBytes.set(image.bytes);
      form.set("media", new Blob([blobBytes.buffer], { type: image.mimeType }), image.filename);
      const response = await readJson(
        await this.request(url, "article image upload", { method: "POST", body: form }),
        "article image upload",
      );
      assertWechatSuccess("article image upload", response);
      if (typeof response.url !== "string" || !response.url) {
        throw new WechatApiError("WeChat article image upload response has no URL", {
          action: "article image upload",
        });
      }
      return { url: normalizeWechatImageUrl(response.url) };
    });
  }

  async uploadPermanentImage(
    credential: WechatCredential,
    image: { bytes: Uint8Array; filename: string; mimeType: string },
  ): Promise<WechatPermanentImageUploadResult> {
    return this.withTokenRetry(credential, async (forceRefresh) => {
      const url = await this.endpoint("/cgi-bin/material/add_material", credential, forceRefresh);
      url.searchParams.set("type", "image");
      const form = new FormData();
      const blobBytes = new Uint8Array(image.bytes.byteLength);
      blobBytes.set(image.bytes);
      form.set("media", new Blob([blobBytes.buffer], { type: image.mimeType }), image.filename);
      const response = await readJson(
        await this.request(url, "image upload", { method: "POST", body: form }),
        "image upload",
      );
      assertWechatSuccess("image upload", response);
      if (
        typeof response.media_id !== "string" ||
        !response.media_id ||
        typeof response.url !== "string" ||
        !response.url
      ) {
        throw new WechatApiError("WeChat image upload response is incomplete", {
          action: "image upload",
        });
      }
      return { mediaId: response.media_id, url: normalizeWechatImageUrl(response.url) };
    });
  }

  async createDraft(credential: WechatCredential, article: WechatDraftArticle): Promise<string> {
    return this.withTokenRetry(credential, async (forceRefresh) => {
      const url = await this.endpoint("/cgi-bin/draft/add", credential, forceRefresh);
      const result = await readJson(
        await this.request(
          url,
          "draft create",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ articles: [toWechatArticle(article)] }),
          },
          true,
        ),
        "draft create",
        true,
      );
      assertWechatSuccess("draft create", result);
      if (typeof result.media_id !== "string" || !result.media_id) {
        throw new WechatApiError("WeChat draft create response has no media_id", {
          action: "draft create",
          uncertain: true,
        });
      }
      return result.media_id;
    });
  }

  async updateDraft(
    credential: WechatCredential,
    mediaId: string,
    article: WechatDraftArticle,
  ): Promise<void> {
    return this.withTokenRetry(credential, async (forceRefresh) => {
      const url = await this.endpoint("/cgi-bin/draft/update", credential, forceRefresh);
      const result = await readJson(
        await this.request(url, "draft update", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ media_id: mediaId, index: 0, articles: toWechatArticle(article) }),
        }),
        "draft update",
      );
      assertWechatSuccess("draft update", result);
    });
  }

  async deleteDraft(credential: WechatCredential, mediaId: string): Promise<void> {
    return this.withTokenRetry(credential, async (forceRefresh) => {
      const url = await this.endpoint("/cgi-bin/draft/delete", credential, forceRefresh);
      const result = await readJson(
        await this.request(url, "draft delete", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ media_id: mediaId }),
        }),
        "draft delete",
      );
      assertWechatSuccess("draft delete", result);
    });
  }

  async deletePermanentMaterial(credential: WechatCredential, mediaId: string): Promise<void> {
    return this.withTokenRetry(credential, async (forceRefresh) => {
      const url = await this.endpoint("/cgi-bin/material/del_material", credential, forceRefresh);
      const result = await readJson(
        await this.request(url, "material delete", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ media_id: mediaId }),
        }),
        "material delete",
      );
      assertWechatSuccess("material delete", result);
    });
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
