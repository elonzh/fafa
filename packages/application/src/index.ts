import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dataUrl, resolveAsset } from "@fafa/assets";
import {
  discoverArticles,
  getFaFaHome,
  type LoadedProject,
  loadProject,
  loadUserConfig,
  parseArticleMetadata,
  resolveArticleSource,
  resolveWechatCredential,
} from "@fafa/config";
import {
  type ArticleMetadata,
  type Diagnostic,
  type DraftReceipt,
  FaFaError,
  hasErrors,
  type Platform,
  type RenderArtifact,
  type ResolvedAsset,
} from "@fafa/domain";
import {
  type ArticleExportResult,
  type ExportDocumentDependencies,
  type ExportDocumentOptions,
  type InspectBrowserRuntimeOptions,
  type InstallBrowserRuntimeOptions,
  type BrowserRuntimeStatus,
  exportDocument,
  inspectBrowserRuntime,
  installBrowserRuntime,
} from "@fafa/exporter";
import {
  createCoverReference,
  manuscriptDisplayName,
  type ParsedArticle,
  parseArticle,
  parseArticleContent,
} from "@fafa/markdown";
import {
  type CodeHighlightTheme,
  prepareWechatRichContent,
  renderWechatArticle,
  resolveWechatTheme,
  type WechatRenderPreparation,
  type WechatTheme,
  wrapWechatPreview,
} from "@fafa/renderer-wechat";
import { createDefaultWechatClient } from "@fafa/wechat-adapter";
import type { WechatCapabilityProbe, WechatDraftClient } from "@fafa/wechat-client";

export interface AssetUploadRecord {
  accountId: string;
  hash: string;
  purpose: string;
  transformKey: string;
  mediaId?: string;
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

interface StoredDraftDelivery {
  articleId: string;
  platform: Platform;
  accountId: string;
  mediaId: string;
  buildHash: string;
  deliveredAt: string;
}

interface StateDocument {
  version: 1;
  operations: OperationRecord[];
  draftDeliveries: StoredDraftDelivery[];
  assetUploads: AssetUploadRecord[];
}

function emptyState(): StateDocument {
  return { version: 1, operations: [], draftDeliveries: [], assetUploads: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === "string";
}

function isOperationRecord(value: unknown): value is OperationRecord {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.type === "string" &&
    (value.status === "running" || value.status === "succeeded" || value.status === "failed") &&
    typeof value.startedAt === "string" &&
    isOptionalString(value.articleId) &&
    isOptionalString(value.accountId) &&
    isOptionalString(value.finishedAt) &&
    isOptionalString(value.errorCode) &&
    isOptionalString(value.errorMessage)
  );
}

function isStoredDraftDelivery(value: unknown): value is StoredDraftDelivery {
  if (!isRecord(value)) return false;
  return (
    typeof value.articleId === "string" &&
    value.platform === "wechat" &&
    typeof value.accountId === "string" &&
    typeof value.mediaId === "string" &&
    typeof value.buildHash === "string" &&
    typeof value.deliveredAt === "string"
  );
}

function isAssetUploadRecord(value: unknown): value is AssetUploadRecord {
  if (!isRecord(value)) return false;
  return (
    typeof value.accountId === "string" &&
    typeof value.hash === "string" &&
    typeof value.purpose === "string" &&
    typeof value.transformKey === "string" &&
    isOptionalString(value.mediaId) &&
    typeof value.url === "string" &&
    typeof value.createdAt === "string"
  );
}

function isStateDocument(value: unknown): value is StateDocument {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<StateDocument>;
  return (
    candidate.version === 1 &&
    Array.isArray(candidate.operations) &&
    candidate.operations.every(isOperationRecord) &&
    Array.isArray(candidate.draftDeliveries) &&
    candidate.draftDeliveries.every(isStoredDraftDelivery) &&
    Array.isArray(candidate.assetUploads) &&
    candidate.assetUploads.every(isAssetUploadRecord)
  );
}

export class FaFaStateStore {
  readonly path: string;
  private memory: StateDocument | undefined;

  constructor(path: string) {
    this.path = path;
    if (path === ":memory:") this.memory = emptyState();
    else mkdirSync(dirname(path), { recursive: true });
  }

  close(): void {}

  private read(): StateDocument {
    if (this.memory) return structuredClone(this.memory);
    if (!existsSync(this.path)) return emptyState();
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(this.path, "utf8"));
    } catch (error) {
      throw new FaFaError("CONFIG_INVALID", `Could not read state file ${this.path}`, {
        cause: error instanceof Error ? error.message : String(error),
      });
    }
    if (!isStateDocument(parsed)) {
      throw new FaFaError("CONFIG_INVALID", `Invalid FaFa state file ${this.path}`);
    }
    return parsed;
  }

  private write(state: StateDocument): void {
    if (this.memory) {
      this.memory = structuredClone(state);
      return;
    }
    const temporary = `${this.path}.${process.pid}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
    renameSync(temporary, this.path);
  }

  startOperation(record: Omit<OperationRecord, "status" | "startedAt">): OperationRecord {
    const operation: OperationRecord = {
      ...record,
      status: "running",
      startedAt: new Date().toISOString(),
    };
    const state = this.read();
    if (state.operations.some((candidate) => candidate.id === operation.id)) {
      throw new FaFaError("CONFIG_INVALID", `Duplicate operation id ${operation.id}`);
    }
    state.operations.push(operation);
    if (state.operations.length > 1000) state.operations.splice(0, state.operations.length - 1000);
    this.write(state);
    return operation;
  }

  finishOperation(id: string, error?: { code?: string; message: string }): void {
    const state = this.read();
    const index = state.operations.findIndex((operation) => operation.id === id);
    if (index < 0) throw new FaFaError("CONFIG_INVALID", `Unknown operation id ${id}`);
    const operation = state.operations[index] as OperationRecord;
    state.operations[index] = {
      ...operation,
      status: error ? "failed" : "succeeded",
      finishedAt: new Date().toISOString(),
      ...(error?.code ? { errorCode: error.code } : {}),
      ...(error ? { errorMessage: error.message } : {}),
    };
    this.write(state);
  }

  listOperations(limit = 50): OperationRecord[] {
    return this.read()
      .operations.sort((left, right) => right.startedAt.localeCompare(left.startedAt))
      .slice(0, limit);
  }

  getDraftDelivery(articleId: string, platform: Platform, accountId: string): DraftReceipt | undefined {
    const stored = this.read().draftDeliveries.find(
      (candidate) =>
        candidate.articleId === articleId &&
        candidate.platform === platform &&
        candidate.accountId === accountId,
    );
    if (!stored) return undefined;
    return {
      ...stored,
      operationId: "stored",
      action: "updated",
    };
  }

  saveDraftDelivery(receipt: DraftReceipt): void {
    const state = this.read();
    const stored: StoredDraftDelivery = {
      articleId: receipt.articleId,
      platform: receipt.platform,
      accountId: receipt.accountId,
      mediaId: receipt.mediaId,
      buildHash: receipt.buildHash,
      deliveredAt: receipt.deliveredAt,
    };
    const index = state.draftDeliveries.findIndex(
      (candidate) =>
        candidate.articleId === receipt.articleId &&
        candidate.platform === receipt.platform &&
        candidate.accountId === receipt.accountId,
    );
    if (index < 0) state.draftDeliveries.push(stored);
    else state.draftDeliveries[index] = stored;
    this.write(state);
  }

  getAssetUpload(
    accountId: string,
    hash: string,
    purpose: string,
    transformKey: string,
  ): AssetUploadRecord | undefined {
    return this.read().assetUploads.find(
      (candidate) =>
        candidate.accountId === accountId &&
        candidate.hash === hash &&
        candidate.purpose === purpose &&
        candidate.transformKey === transformKey &&
        (purpose !== "cover" || typeof candidate.mediaId === "string"),
    );
  }

  saveAssetUpload(record: AssetUploadRecord): void {
    const state = this.read();
    const index = state.assetUploads.findIndex(
      (candidate) =>
        candidate.accountId === record.accountId &&
        candidate.hash === record.hash &&
        candidate.purpose === record.purpose &&
        candidate.transformKey === record.transformKey,
    );
    if (index < 0) state.assetUploads.push(record);
    else state.assetUploads[index] = record;
    this.write(state);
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
  metadata: ArticleMetadata;
  theme: WechatTheme;
  codeTheme: CodeHighlightTheme;
  renderPreparation: WechatRenderPreparation;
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

export interface FaFaServiceOptions {
  home?: string;
  environment?: NodeJS.ProcessEnv;
  wechat?: WechatDraftClient;
  assetFetcher?: typeof fetch;
  exporter?: ExportDocumentDependencies;
}

export type ArticleExportOptions = Pick<
  ExportDocumentOptions,
  "format" | "appearance" | "width" | "browserPath"
>;

export type ExportBrowserInspectionOptions = Omit<InspectBrowserRuntimeOptions, "home">;
export type ExportBrowserInstallOptions = Omit<InstallBrowserRuntimeOptions, "home">;

export function inspectExportBrowser(
  home: string,
  options: ExportBrowserInspectionOptions = {},
): Promise<BrowserRuntimeStatus> {
  return inspectBrowserRuntime({ home, ...options });
}

export function installExportBrowser(
  home: string,
  options: ExportBrowserInstallOptions = {},
): Promise<BrowserRuntimeStatus> {
  return installBrowserRuntime({ home, ...options });
}

export class FaFaService {
  readonly project: LoadedProject;
  readonly state: FaFaStateStore;
  private readonly home: string;
  private readonly wechat: WechatDraftClient;
  private readonly assetFetcher: typeof fetch | undefined;
  private readonly exporter: ExportDocumentDependencies;

  private constructor(project: LoadedProject, state: FaFaStateStore, options: FaFaServiceOptions) {
    this.project = project;
    this.state = state;
    this.home = options.home ?? getFaFaHome(options.environment);
    this.wechat = options.wechat ?? createDefaultWechatClient(this.home);
    this.assetFetcher = options.assetFetcher;
    this.exporter = options.exporter ?? {};
  }

  static async open(startPath = process.cwd(), options: FaFaServiceOptions = {}): Promise<FaFaService> {
    const project = await loadProject(startPath);
    const statePath = join(project.root, ".fafa", "state.json");
    return new FaFaService(project, new FaFaStateStore(statePath), options);
  }

  close(): void {
    this.state.close();
  }

  async listArticles(): Promise<ArticleListItem[]> {
    const sources = await discoverArticles(this.project);
    return Promise.all(
      sources.map(async (source) => {
        const parsed = await parseArticle(this.project.root, source.sourcePath);
        return {
          id: parsed.manuscript.id,
          name: manuscriptDisplayName(parsed),
          path: source.inputPath,
        };
      }),
    );
  }

  async build(articleInput: string): Promise<BuildResult> {
    const source = await resolveArticleSource(this.project, articleInput);
    const parsed = await parseArticle(this.project.root, source.sourcePath);
    return this.buildParsed(source.articleDir, parsed);
  }

  async buildSource(markdown: string, sourceInput: string): Promise<BuildResult> {
    const source = await resolveArticleSource(this.project, sourceInput);
    const parsed = await parseArticleContent(
      this.project.root,
      source.articleDir,
      markdown,
      source.sourcePath,
    );
    return this.buildParsed(source.articleDir, parsed);
  }

  async exportArticle(articleInput: string, options: ArticleExportOptions): Promise<ArticleExportResult> {
    const build = await this.build(articleInput);
    return this.exportBuild(build, options);
  }

  async exportSource(
    markdown: string,
    sourceInput: string,
    options: ArticleExportOptions,
  ): Promise<ArticleExportResult> {
    const build = await this.buildSource(markdown, sourceInput);
    return this.exportBuild(build, options);
  }

  private async exportBuild(build: BuildResult, options: ArticleExportOptions): Promise<ArticleExportResult> {
    if (hasErrors(build.artifact.diagnostics)) {
      throw new FaFaError("CHECK_FAILED", "Article failed validation", {
        diagnostics: build.artifact.diagnostics,
      });
    }
    const exported = await exportDocument(
      {
        format: options.format,
        title: build.metadata.title,
        articleHtml: build.artifact.html,
        home: this.home,
        ...(options.appearance ? { appearance: options.appearance } : {}),
        ...(options.width === undefined ? {} : { width: options.width }),
        ...(options.browserPath ? { browserPath: options.browserPath } : {}),
      },
      this.exporter,
    );
    return {
      ...exported,
      articleId: build.artifact.articleId,
      buildHash: build.artifact.buildHash,
    };
  }

  inspectExportBrowser(options: ExportBrowserInspectionOptions = {}): Promise<BrowserRuntimeStatus> {
    return inspectExportBrowser(this.home, options);
  }

  installExportBrowser(options: ExportBrowserInstallOptions = {}): Promise<BrowserRuntimeStatus> {
    return installExportBrowser(this.home, options);
  }

  private async buildParsed(articleDir: string, parsed: ParsedArticle): Promise<BuildResult> {
    const loadedMetadata = parseArticleMetadata(parsed.manuscript.frontmatter, parsed.manuscript.sourcePath);
    const metadata: ArticleMetadata = {
      ...loadedMetadata,
      theme: loadedMetadata.theme ?? this.project.config.defaults.theme,
      codeTheme: loadedMetadata.codeTheme ?? this.project.config.defaults.codeTheme,
      imageCaption: loadedMetadata.imageCaption ?? this.project.config.defaults.imageCaption,
      ...(loadedMetadata.author
        ? {}
        : this.project.config.defaults.author
          ? { author: this.project.config.defaults.author }
          : {}),
    };

    const [resolvedArticleAssets, theme, renderPreparation] = await Promise.all([
      Promise.all(
        parsed.assets.map((reference) =>
          resolveAsset(reference, this.assetFetcher ? { fetcher: this.assetFetcher } : {}),
        ),
      ),
      resolveWechatTheme(this.project.root, metadata.theme ?? "default"),
      prepareWechatRichContent(parsed, metadata.codeTheme ?? "github-light"),
    ]);
    const inlineAssets = [...resolvedArticleAssets, ...renderPreparation.assets];
    const firstInline = inlineAssets[0];
    if (!metadata.cover && !firstInline) {
      throw new FaFaError(
        "CHECK_FAILED",
        `Article ${parsed.manuscript.id} has no explicit cover or inline image`,
      );
    }
    const cover = metadata.cover
      ? await resolveAsset(
          createCoverReference(this.project.root, articleDir, metadata.cover),
          this.assetFetcher ? { fetcher: this.assetFetcher } : {},
        )
      : {
          ...(firstInline as NonNullable<typeof firstInline>),
          id: `cover-fallback-${firstInline?.id}`,
          purpose: "cover" as const,
        };
    const assets = [...inlineAssets, cover];

    const hashes = new Map(assets.map((asset) => [asset.id, asset.hash]));
    const previewUrls = new Map(
      assets.filter((asset) => asset.purpose === "inline").map((asset) => [asset.id, dataUrl(asset)]),
    );
    const [artifact, previewArtifact] = await Promise.all([
      renderWechatArticle(parsed, metadata, {
        theme,
        preparation: renderPreparation,
        assets,
        assetUrls: previewUrls,
        assetHashes: hashes,
        miniprograms: this.project.config.miniprograms,
      }),
      renderWechatArticle(parsed, metadata, {
        theme,
        preparation: renderPreparation,
        assets,
        assetUrls: previewUrls,
        assetHashes: hashes,
        includeSourceLocations: true,
        miniprograms: this.project.config.miniprograms,
      }),
    ]);
    return {
      project: this.project,
      articleDir,
      parsed,
      metadata,
      theme,
      codeTheme: renderPreparation.codeTheme,
      renderPreparation,
      assets,
      cover,
      artifact,
      previewHtml: wrapWechatPreview(metadata.title, previewArtifact.html),
    };
  }

  private async resolveDeliveryAccountId(accountId?: string): Promise<string> {
    const config = await loadUserConfig(this.home);
    const resolved = accountId ?? config.defaultAccount;
    if (!resolved) {
      throw new FaFaError(
        "CREDENTIAL_MISSING",
        "No WeChat account selected and no default account is configured",
      );
    }
    return resolved;
  }

  async planDraftPush(articleInput: string, accountId?: string): Promise<DraftPushPlan> {
    const [build, targetAccountId] = await Promise.all([
      this.build(articleInput),
      this.resolveDeliveryAccountId(accountId),
    ]);
    const previous = this.state.getDraftDelivery(build.parsed.manuscript.id, "wechat", targetAccountId);
    let uploads = 0;
    let reusedUploads = 0;
    for (const asset of build.assets) {
      const cached = this.state.getAssetUpload(
        targetAccountId,
        asset.hash,
        asset.purpose,
        asset.transformKey,
      );
      if (cached) reusedUploads += 1;
      else uploads += 1;
    }
    return {
      articleId: build.parsed.manuscript.id,
      accountId: targetAccountId,
      buildHash: build.artifact.buildHash,
      action: previous ? "update" : "create",
      uploads,
      reusedUploads,
      diagnostics: build.artifact.diagnostics,
    };
  }

  async probeAccount(accountId: string): Promise<WechatCapabilityProbe> {
    const credential = await resolveWechatCredential(accountId, this.home);
    return this.wechat.probeDraftCapability(credential);
  }

  async pushDraft(articleInput: string, accountId?: string): Promise<DraftReceipt> {
    const [build, targetAccountId] = await Promise.all([
      this.build(articleInput),
      this.resolveDeliveryAccountId(accountId),
    ]);
    if (hasErrors(build.artifact.diagnostics)) {
      throw new FaFaError("CHECK_FAILED", "Article failed validation", {
        diagnostics: build.artifact.diagnostics,
      });
    }

    const operationId = randomUUID();
    this.state.startOperation({
      id: operationId,
      type: "wechat.draft.push",
      articleId: build.parsed.manuscript.id,
      accountId: targetAccountId,
    });

    try {
      const credential = await resolveWechatCredential(targetAccountId, this.home);
      const inlineUrls = new Map<string, string>();
      let coverMediaId: string | undefined;
      for (const asset of build.assets) {
        const cached = this.state.getAssetUpload(
          targetAccountId,
          asset.hash,
          asset.purpose,
          asset.transformKey,
        );
        const upload =
          cached ??
          (asset.purpose === "inline"
            ? await this.wechat.uploadArticleImage(credential, {
                bytes: asset.bytes,
                filename: asset.filename,
                mimeType: asset.mimeType,
              })
            : await this.wechat.uploadPermanentImage(credential, {
                bytes: asset.bytes,
                filename: asset.filename,
                mimeType: asset.mimeType,
              }));
        const mediaId =
          "mediaId" in upload && typeof upload.mediaId === "string" ? upload.mediaId : undefined;
        if (!cached) {
          this.state.saveAssetUpload({
            accountId: targetAccountId,
            hash: asset.hash,
            purpose: asset.purpose,
            transformKey: asset.transformKey,
            ...(mediaId ? { mediaId } : {}),
            url: upload.url,
            createdAt: new Date().toISOString(),
          });
        }
        if (asset.purpose === "inline") inlineUrls.set(asset.id, upload.url);
        if (asset.id === build.cover.id) coverMediaId = mediaId;
      }
      if (!coverMediaId) throw new FaFaError("DELIVERY_FAILED", "Cover upload produced no media_id");

      const hashes = new Map(build.assets.map((asset) => [asset.id, asset.hash]));
      const finalArtifact = await renderWechatArticle(build.parsed, build.metadata, {
        theme: build.theme,
        preparation: build.renderPreparation,
        assets: build.assets,
        assetUrls: inlineUrls,
        final: true,
        assetHashes: hashes,
        miniprograms: this.project.config.miniprograms,
      });
      if (hasErrors(finalArtifact.diagnostics)) {
        throw new FaFaError("CHECK_FAILED", "Final WeChat HTML failed validation", {
          diagnostics: finalArtifact.diagnostics,
        });
      }

      const current = await this.build(articleInput);
      if (current.artifact.buildHash !== build.artifact.buildHash) {
        throw new FaFaError("STALE_BUILD", "Source content or assets changed while the draft was uploading");
      }

      const previous = this.state.getDraftDelivery(build.parsed.manuscript.id, "wechat", targetAccountId);
      const article = {
        title: build.metadata.title,
        content: finalArtifact.html,
        thumbMediaId: coverMediaId,
        needOpenComment: build.metadata.comments.open,
        onlyFansCanComment: build.metadata.comments.fansOnly,
        ...(build.metadata.author ? { author: build.metadata.author } : {}),
        ...(build.metadata.summary ? { digest: build.metadata.summary } : {}),
        ...(build.metadata.sourceUrl ? { contentSourceUrl: build.metadata.sourceUrl } : {}),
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
        accountId: targetAccountId,
        platform: "wechat",
        mediaId,
        buildHash: finalArtifact.buildHash,
        action,
        deliveredAt: new Date().toISOString(),
      };
      this.state.saveDraftDelivery(receipt);
      this.state.finishOperation(operationId);
      return receipt;
    } catch (error) {
      this.state.finishOperation(operationId, {
        message: error instanceof Error ? error.message : String(error),
        ...(error instanceof FaFaError ? { code: error.code } : {}),
      });
      throw error;
    }
  }
}
