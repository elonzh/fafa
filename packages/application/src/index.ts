import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { dataUrl, resolveAsset } from "@fafa/assets";
import {
  discoverArticles,
  getFafaHome,
  type LoadedProject,
  loadPlatformVariant,
  loadProject,
  resolveArticleDirectory,
  resolveInsideProject,
  resolveWechatCredential,
} from "@fafa/config";
import {
  type Diagnostic,
  type DraftReceipt,
  FafaError,
  hasErrors,
  type Platform,
  type PlatformVariant,
  type RenderArtifact,
  type ResolvedAsset,
} from "@fafa/domain";
import {
  createCoverReference,
  manuscriptDisplayName,
  type ParsedArticle,
  parseArticle,
  parseArticleContent,
} from "@fafa/markdown";
import { renderWechatArticle, wrapWechatPreview } from "@fafa/renderer-wechat";
import {
  createDefaultWechatClient,
  type WechatCapabilityProbe,
  type WechatDraftClient,
} from "@fafa/wechat-adapter";

export interface AssetUploadRecord {
  accountId: string;
  hash: string;
  purpose: string;
  transformKey: string;
  mediaId: string;
  url: string;
  createdAt: string;
}

export interface OperationRecord {
  id: string;
  type: string;
  status: "running" | "succeeded" | "failed";
  articleId?: string;
  accountId?: string;
  startedAt: string;
  finishedAt?: string;
  errorCode?: string;
  errorMessage?: string;
}

interface DraftDeliveryRow {
  article_id: string;
  platform: string;
  account_id: string;
  media_id: string;
  build_hash: string;
  delivered_at: string;
}

interface AssetUploadRow {
  account_id: string;
  asset_hash: string;
  purpose: string;
  transform_key: string;
  media_id: string;
  url: string;
  created_at: string;
}

export class FafaDatabase {
  readonly database: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.database = new DatabaseSync(path);
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
    this.migrate();
  }

  close(): void {
    this.database.close();
  }

  private migrate(): void {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      );
    `);
    const row = this.database.prepare("SELECT MAX(version) AS version FROM schema_migrations").get() as {
      version: number | null;
    };
    if ((row.version ?? 0) < 1) {
      this.database.exec(`
        BEGIN;
        CREATE TABLE operations (
          id TEXT PRIMARY KEY,
          type TEXT NOT NULL,
          status TEXT NOT NULL,
          article_id TEXT,
          account_id TEXT,
          started_at TEXT NOT NULL,
          finished_at TEXT,
          error_code TEXT,
          error_message TEXT
        );
        CREATE TABLE draft_deliveries (
          article_id TEXT NOT NULL,
          platform TEXT NOT NULL,
          account_id TEXT NOT NULL,
          media_id TEXT NOT NULL,
          build_hash TEXT NOT NULL,
          delivered_at TEXT NOT NULL,
          PRIMARY KEY (article_id, platform, account_id)
        );
        CREATE TABLE asset_uploads (
          account_id TEXT NOT NULL,
          asset_hash TEXT NOT NULL,
          purpose TEXT NOT NULL,
          transform_key TEXT NOT NULL,
          media_id TEXT NOT NULL,
          url TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (account_id, asset_hash, purpose, transform_key)
        );
        INSERT INTO schema_migrations(version, applied_at) VALUES (1, datetime('now'));
        COMMIT;
      `);
    }
  }

  startOperation(record: Omit<OperationRecord, "status" | "startedAt">): OperationRecord {
    const operation: OperationRecord = {
      ...record,
      status: "running",
      startedAt: new Date().toISOString(),
    };
    this.database
      .prepare(
        `INSERT INTO operations(id, type, status, article_id, account_id, started_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        operation.id,
        operation.type,
        operation.status,
        operation.articleId ?? null,
        operation.accountId ?? null,
        operation.startedAt,
      );
    return operation;
  }

  finishOperation(id: string, error?: { code?: string; message: string }): void {
    this.database
      .prepare(
        `UPDATE operations
         SET status = ?, finished_at = ?, error_code = ?, error_message = ?
         WHERE id = ?`,
      )
      .run(
        error ? "failed" : "succeeded",
        new Date().toISOString(),
        error?.code ?? null,
        error?.message ?? null,
        id,
      );
  }

  listOperations(limit = 50): OperationRecord[] {
    const rows = this.database
      .prepare(
        `SELECT id, type, status, article_id, account_id, started_at, finished_at, error_code, error_message
         FROM operations ORDER BY started_at DESC LIMIT ?`,
      )
      .all(limit) as Array<Record<string, string | null>>;
    return rows.map((row) => ({
      id: row.id as string,
      type: row.type as string,
      status: row.status as OperationRecord["status"],
      startedAt: row.started_at as string,
      ...(row.article_id ? { articleId: row.article_id } : {}),
      ...(row.account_id ? { accountId: row.account_id } : {}),
      ...(row.finished_at ? { finishedAt: row.finished_at } : {}),
      ...(row.error_code ? { errorCode: row.error_code } : {}),
      ...(row.error_message ? { errorMessage: row.error_message } : {}),
    }));
  }

  getDraftDelivery(articleId: string, platform: Platform, accountId: string): DraftReceipt | undefined {
    const row = this.database
      .prepare(
        `SELECT article_id, platform, account_id, media_id, build_hash, delivered_at
         FROM draft_deliveries WHERE article_id = ? AND platform = ? AND account_id = ?`,
      )
      .get(articleId, platform, accountId) as DraftDeliveryRow | undefined;
    if (!row) return undefined;
    return {
      operationId: "stored",
      articleId: row.article_id,
      platform: row.platform as Platform,
      accountId: row.account_id,
      mediaId: row.media_id,
      buildHash: row.build_hash,
      deliveredAt: row.delivered_at,
      action: "updated",
    };
  }

  saveDraftDelivery(receipt: DraftReceipt): void {
    this.database
      .prepare(
        `INSERT INTO draft_deliveries(article_id, platform, account_id, media_id, build_hash, delivered_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(article_id, platform, account_id) DO UPDATE SET
           media_id = excluded.media_id,
           build_hash = excluded.build_hash,
           delivered_at = excluded.delivered_at`,
      )
      .run(
        receipt.articleId,
        receipt.platform,
        receipt.accountId,
        receipt.mediaId,
        receipt.buildHash,
        receipt.deliveredAt,
      );
  }

  getAssetUpload(
    accountId: string,
    hash: string,
    purpose: string,
    transformKey: string,
  ): AssetUploadRecord | undefined {
    const row = this.database
      .prepare(
        `SELECT account_id, asset_hash, purpose, transform_key, media_id, url, created_at
         FROM asset_uploads
         WHERE account_id = ? AND asset_hash = ? AND purpose = ? AND transform_key = ?`,
      )
      .get(accountId, hash, purpose, transformKey) as AssetUploadRow | undefined;
    if (!row) return undefined;
    return {
      accountId: row.account_id,
      hash: row.asset_hash,
      purpose: row.purpose,
      transformKey: row.transform_key,
      mediaId: row.media_id,
      url: row.url,
      createdAt: row.created_at,
    };
  }

  saveAssetUpload(record: AssetUploadRecord): void {
    this.database
      .prepare(
        `INSERT INTO asset_uploads(account_id, asset_hash, purpose, transform_key, media_id, url, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(account_id, asset_hash, purpose, transform_key) DO UPDATE SET
           media_id = excluded.media_id,
           url = excluded.url,
           created_at = excluded.created_at`,
      )
      .run(
        record.accountId,
        record.hash,
        record.purpose,
        record.transformKey,
        record.mediaId,
        record.url,
        record.createdAt,
      );
  }
}

export interface ArticleListItem {
  id: string;
  name: string;
  path: string;
}

export interface BuildResult {
  project: LoadedProject;
  articleDir: string;
  parsed: ParsedArticle;
  variant: PlatformVariant;
  assets: ResolvedAsset[];
  cover: ResolvedAsset;
  artifact: RenderArtifact;
  previewHtml: string;
}

export interface DraftPushPlan {
  articleId: string;
  accountId: string;
  buildHash: string;
  action: "create" | "update";
  uploads: number;
  reusedUploads: number;
  diagnostics: Diagnostic[];
}

export interface FafaServiceOptions {
  home?: string;
  environment?: NodeJS.ProcessEnv;
  wechat?: WechatDraftClient;
  assetFetcher?: typeof fetch;
}

export class FafaService {
  readonly project: LoadedProject;
  readonly database: FafaDatabase;
  private readonly home: string;
  private readonly environment: NodeJS.ProcessEnv;
  private readonly wechat: WechatDraftClient;
  private readonly assetFetcher: typeof fetch | undefined;

  private constructor(project: LoadedProject, database: FafaDatabase, options: FafaServiceOptions) {
    this.project = project;
    this.database = database;
    this.home = options.home ?? getFafaHome(options.environment);
    this.environment = options.environment ?? process.env;
    this.wechat = options.wechat ?? createDefaultWechatClient(this.home);
    this.assetFetcher = options.assetFetcher;
  }

  static async open(startPath = process.cwd(), options: FafaServiceOptions = {}): Promise<FafaService> {
    const project = await loadProject(startPath);
    const databasePath = resolveInsideProject(project.root, project.config.database);
    return new FafaService(project, new FafaDatabase(databasePath), options);
  }

  close(): void {
    this.database.close();
  }

  async listArticles(): Promise<ArticleListItem[]> {
    const directories = await discoverArticles(this.project);
    return Promise.all(
      directories.map(async (articleDir) => {
        const parsed = await parseArticle(this.project.root, articleDir);
        return {
          id: parsed.manuscript.id,
          name: manuscriptDisplayName(parsed),
          path: relative(this.project.root, articleDir),
        };
      }),
    );
  }

  async build(articleInput: string, accountId?: string): Promise<BuildResult> {
    const articleDir = await resolveArticleDirectory(this.project, articleInput);
    const [parsed, loadedVariant] = await Promise.all([
      parseArticle(this.project.root, articleDir),
      loadPlatformVariant(articleDir, accountId),
    ]);
    return this.buildParsed(articleDir, parsed, loadedVariant.variant);
  }

  async buildSource(markdown: string, baseDir: string, accountId?: string): Promise<BuildResult> {
    const articleDir = resolveInsideProject(this.project.root, baseDir);
    const [parsed, loadedVariant] = await Promise.all([
      parseArticleContent(this.project.root, articleDir, markdown),
      loadPlatformVariant(articleDir, accountId),
    ]);
    return this.buildParsed(articleDir, parsed, loadedVariant.variant);
  }

  private async buildParsed(
    articleDir: string,
    parsed: ParsedArticle,
    loadedVariant: PlatformVariant,
  ): Promise<BuildResult> {
    const variant: PlatformVariant = {
      ...loadedVariant,
      theme: loadedVariant.theme ?? this.project.config.defaults.theme,
      ...(loadedVariant.author
        ? {}
        : this.project.config.defaults.author
          ? { author: this.project.config.defaults.author }
          : {}),
    };

    const firstInline = parsed.assets[0];
    if (!variant.cover && !firstInline) {
      throw new FafaError(
        "CHECK_FAILED",
        `Article ${parsed.manuscript.id} has no explicit cover or inline image`,
      );
    }
    const coverReference = variant.cover
      ? createCoverReference(this.project.root, articleDir, variant.cover)
      : {
          ...(firstInline as NonNullable<typeof firstInline>),
          id: `cover-fallback-${firstInline?.id}`,
          purpose: "cover" as const,
        };
    const references = [...parsed.assets, coverReference];
    const assets = await Promise.all(
      references.map((reference) =>
        resolveAsset(reference, this.assetFetcher ? { fetcher: this.assetFetcher } : {}),
      ),
    );
    const cover = assets.at(-1);
    if (!cover) throw new FafaError("CHECK_FAILED", "Cover resolution produced no asset");

    const hashes = new Map(assets.map((asset) => [asset.id, asset.hash]));
    const previewUrls = new Map(
      assets.filter((asset) => asset.purpose === "inline").map((asset) => [asset.id, dataUrl(asset)]),
    );
    const artifact = renderWechatArticle(parsed, variant, previewUrls, false, hashes);
    return {
      project: this.project,
      articleDir,
      parsed,
      variant,
      assets,
      cover,
      artifact,
      previewHtml: wrapWechatPreview(variant.title, artifact.html),
    };
  }

  async planDraftPush(articleInput: string, accountId?: string): Promise<DraftPushPlan> {
    const build = await this.build(articleInput, accountId);
    const previous = this.database.getDraftDelivery(
      build.parsed.manuscript.id,
      "wechat",
      build.variant.accountId,
    );
    let uploads = 0;
    let reusedUploads = 0;
    for (const asset of build.assets) {
      const cached = this.database.getAssetUpload(
        build.variant.accountId,
        asset.hash,
        asset.purpose,
        asset.transformKey,
      );
      if (cached) reusedUploads += 1;
      else uploads += 1;
    }
    return {
      articleId: build.parsed.manuscript.id,
      accountId: build.variant.accountId,
      buildHash: build.artifact.buildHash,
      action: previous ? "update" : "create",
      uploads,
      reusedUploads,
      diagnostics: build.artifact.diagnostics,
    };
  }

  async probeAccount(accountId: string): Promise<WechatCapabilityProbe> {
    const credential = await resolveWechatCredential(accountId, this.environment, this.home);
    return this.wechat.probe(credential);
  }

  async pushDraft(articleInput: string, accountId?: string): Promise<DraftReceipt> {
    const build = await this.build(articleInput, accountId);
    if (hasErrors(build.artifact.diagnostics)) {
      throw new FafaError("CHECK_FAILED", "Article failed validation", {
        diagnostics: build.artifact.diagnostics,
      });
    }

    const operationId = randomUUID();
    this.database.startOperation({
      id: operationId,
      type: "wechat.draft.push",
      articleId: build.parsed.manuscript.id,
      accountId: build.variant.accountId,
    });

    try {
      const credential = await resolveWechatCredential(build.variant.accountId, this.environment, this.home);
      const inlineUrls = new Map<string, string>();
      let coverMediaId: string | undefined;
      for (const asset of build.assets) {
        const cached = this.database.getAssetUpload(
          build.variant.accountId,
          asset.hash,
          asset.purpose,
          asset.transformKey,
        );
        const upload =
          cached ??
          (await this.wechat.uploadImage(credential, {
            bytes: asset.bytes,
            filename: asset.filename,
            mimeType: asset.mimeType,
          }));
        if (!cached) {
          this.database.saveAssetUpload({
            accountId: build.variant.accountId,
            hash: asset.hash,
            purpose: asset.purpose,
            transformKey: asset.transformKey,
            mediaId: upload.mediaId,
            url: upload.url,
            createdAt: new Date().toISOString(),
          });
        }
        if (asset.purpose === "inline") inlineUrls.set(asset.id, upload.url);
        if (asset.id === build.cover.id) coverMediaId = upload.mediaId;
      }
      if (!coverMediaId) throw new FafaError("DELIVERY_FAILED", "Cover upload produced no media_id");

      const hashes = new Map(build.assets.map((asset) => [asset.id, asset.hash]));
      const finalArtifact = renderWechatArticle(build.parsed, build.variant, inlineUrls, true, hashes);
      if (hasErrors(finalArtifact.diagnostics)) {
        throw new FafaError("CHECK_FAILED", "Final WeChat HTML failed validation", {
          diagnostics: finalArtifact.diagnostics,
        });
      }

      const current = await this.build(articleInput, accountId);
      if (current.artifact.buildHash !== build.artifact.buildHash) {
        throw new FafaError("STALE_BUILD", "Source content or assets changed while the draft was uploading");
      }

      const previous = this.database.getDraftDelivery(
        build.parsed.manuscript.id,
        "wechat",
        build.variant.accountId,
      );
      const article = {
        title: build.variant.title,
        content: finalArtifact.html,
        thumbMediaId: coverMediaId,
        needOpenComment: build.variant.comments.open,
        onlyFansCanComment: build.variant.comments.fansOnly,
        ...(build.variant.author ? { author: build.variant.author } : {}),
        ...(build.variant.summary ? { digest: build.variant.summary } : {}),
        ...(build.variant.sourceUrl ? { contentSourceUrl: build.variant.sourceUrl } : {}),
      };
      let mediaId: string;
      let action: DraftReceipt["action"];
      if (previous) {
        await this.wechat.updateDraft(credential, previous.mediaId, article);
        mediaId = previous.mediaId;
        action = "updated";
      } else {
        mediaId = await this.wechat.createDraft(credential, article);
        action = "created";
      }

      const receipt: DraftReceipt = {
        operationId,
        articleId: build.parsed.manuscript.id,
        accountId: build.variant.accountId,
        platform: "wechat",
        mediaId,
        buildHash: finalArtifact.buildHash,
        action,
        deliveredAt: new Date().toISOString(),
      };
      this.database.saveDraftDelivery(receipt);
      this.database.finishOperation(operationId);
      return receipt;
    } catch (error) {
      this.database.finishOperation(operationId, {
        message: error instanceof Error ? error.message : String(error),
        ...(error instanceof FafaError ? { code: error.code } : {}),
      });
      throw error;
    }
  }
}
