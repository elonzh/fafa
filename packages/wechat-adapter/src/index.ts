import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { FaFaError } from "@fafa/domain";
import {
  type CachedAccessToken,
  type TokenStore,
  WechatApiError,
  type WechatArticleImageUploadResult,
  type WechatCapabilityProbe,
  type WechatClientOptions,
  type WechatCredential,
  type WechatDraftArticle,
  type WechatDraftClient,
  WechatOfficialAccountClient,
  type WechatPermanentImageUploadResult,
} from "@fafa/wechat-client";

function isCachedAccessToken(value: unknown): value is CachedAccessToken {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.accessToken === "string" &&
    candidate.accessToken.length > 0 &&
    typeof candidate.expiresAt === "number" &&
    Number.isFinite(candidate.expiresAt)
  );
}

export class JsonTokenStore implements TokenStore {
  private readonly directory: string;
  private readonly legacyPath: string;

  constructor(home: string) {
    this.directory = join(home, "tokens");
    this.legacyPath = join(home, "tokens.json");
  }

  private tokenPath(appId: string): string {
    const hash = createHash("sha256").update(appId).digest("hex").slice(0, 24);
    return join(this.directory, `${hash}.json`);
  }

  private async readLegacy(appId: string): Promise<CachedAccessToken | undefined> {
    try {
      const parsed = JSON.parse(await readFile(this.legacyPath, "utf8")) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
      const entry = (parsed as Record<string, unknown>)[appId];
      return isCachedAccessToken(entry) ? entry : undefined;
    } catch {
      return undefined;
    }
  }

  async get(appId: string): Promise<CachedAccessToken | undefined> {
    const filePath = this.tokenPath(appId);
    try {
      const parsed = JSON.parse(await readFile(filePath, "utf8")) as unknown;
      if (isCachedAccessToken(parsed)) return parsed;
      await rm(filePath, { force: true }).catch(() => {});
      return undefined;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return this.readLegacy(appId);
      }
      if (error instanceof SyntaxError) {
        await rm(filePath, { force: true }).catch(() => {});
        return undefined;
      }
      throw error;
    }
  }

  async set(appId: string, token: CachedAccessToken): Promise<void> {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const filePath = this.tokenPath(appId);
    const temporary = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(temporary, `${JSON.stringify(token, null, 2)}\n`, { mode: 0o600 });
    await rename(temporary, filePath);
  }

  async remove(appId: string): Promise<void> {
    await rm(this.tokenPath(appId), { force: true });
  }
}

export class FaFaWechatClient implements WechatDraftClient {
  private readonly client: WechatOfficialAccountClient;

  constructor(tokenStore: TokenStore, fetcher?: typeof fetch, options?: WechatClientOptions) {
    this.client = new WechatOfficialAccountClient(tokenStore, fetcher, options);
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
        ...(error.uncertain === undefined ? {} : { uncertain: error.uncertain }),
      });
    }
  }
}

export function createDefaultWechatClient(home: string): FaFaWechatClient {
  return new FaFaWechatClient(new JsonTokenStore(home));
}
