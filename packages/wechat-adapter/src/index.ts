import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { FaFaError } from "@fafa/domain";
import {
  type CachedAccessToken,
  type TokenStore,
  WechatApiError,
  type WechatArticleImageUploadResult,
  type WechatCapabilityProbe,
  type WechatCredential,
  type WechatDraftArticle,
  type WechatDraftClient,
  WechatOfficialAccountClient,
  type WechatPermanentImageUploadResult,
} from "@fafa/wechat-client";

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

export class FaFaWechatClient implements WechatDraftClient {
  private readonly client: WechatOfficialAccountClient;

  constructor(tokenStore: TokenStore, fetcher?: typeof fetch) {
    this.client = new WechatOfficialAccountClient(tokenStore, fetcher);
  }

  probeDraftCapability(credential: WechatCredential): Promise<WechatCapabilityProbe> {
    return this.call(() => this.client.probeDraftCapability(credential));
  }

  uploadArticleImage(
    credential: WechatCredential,
    image: { bytes: Uint8Array; filename: string; mimeType: string },
  ): Promise<WechatArticleImageUploadResult> {
    return this.call(() => this.client.uploadArticleImage(credential, image));
  }

  uploadPermanentImage(
    credential: WechatCredential,
    image: { bytes: Uint8Array; filename: string; mimeType: string },
  ): Promise<WechatPermanentImageUploadResult> {
    return this.call(() => this.client.uploadPermanentImage(credential, image));
  }

  createDraft(credential: WechatCredential, article: WechatDraftArticle): Promise<string> {
    return this.call(() => this.client.createDraft(credential, article));
  }

  updateDraft(credential: WechatCredential, mediaId: string, article: WechatDraftArticle): Promise<void> {
    return this.call(() => this.client.updateDraft(credential, mediaId, article));
  }

  private async call<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof WechatApiError)) throw error;
      throw new FaFaError("WECHAT_API_ERROR", error.message, {
        ...(error.action === undefined ? {} : { action: error.action }),
        ...(error.errcode === undefined ? {} : { errcode: error.errcode }),
        ...(error.errmsg === undefined ? {} : { errmsg: error.errmsg }),
        ...(error.status === undefined ? {} : { status: error.status }),
      });
    }
  }
}

export function createDefaultWechatClient(home: string): FaFaWechatClient {
  return new FaFaWechatClient(new JsonTokenStore(home));
}
