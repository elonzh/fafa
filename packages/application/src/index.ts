import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { dataUrl, resolveAsset } from "@fafa/assets";
import {
  discoverArticles,
  getFaFaHome,
  type LoadedProject,
  loadProject,
  loadProjectAtRoot,
  loadUserConfig,
  parseArticleMetadata,
  resolveArticleSource,
  resolveWechatCredential,
  withFileLock,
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
  type BrowserRuntimeStatus,
  type ExportDocumentDependencies,
  type ExportDocumentOptions,
  type InspectBrowserRuntimeOptions,
  type InstallBrowserRuntimeOptions,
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
  appId?: string;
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
  uncertain?: boolean;
}

interface StoredDraftDelivery {
  articleId: string;
  platform: Platform;
  accountId: string;
  appId?: string;
  mediaId: string;
  buildHash: string;
  deliveredAt: string;
}

export interface PendingDraftCreate {
  articleId: string;
  platform: Platform;
  accountId: string;
  appId: string;
  operationId: string;
  buildHash: string;
  recordedAt: string;
  reason: string;
}

interface StateDocument {
  version: 1;
  operations: OperationRecord[];
  draftDeliveries: StoredDraftDelivery[];
  assetUploads: AssetUploadRecord[];
  pendingCreates?: PendingDraftCreate[];
}

function emptyState(): StateDocument {
  return { version: 1, operations: [], draftDeliveries: [], assetUploads: [], pendingCreates: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === "string";
}

function isOptionalBoolean(value: unknown): boolean {
  return value === undefined || typeof value === "boolean";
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
    isOptionalString(value.errorMessage) &&
    isOptionalBoolean(value.uncertain)
  );
}

function isStoredDraftDelivery(value: unknown): value is StoredDraftDelivery {
  if (!isRecord(value)) return false;
  return (
    typeof value.articleId === "string" &&
    value.platform === "wechat" &&
    typeof value.accountId === "string" &&
    isOptionalString(value.appId) &&
    typeof value.mediaId === "string" &&
    typeof value.buildHash === "string" &&
    typeof value.deliveredAt === "string"
  );
}

function isAssetUploadRecord(value: unknown): value is AssetUploadRecord {
  if (!isRecord(value)) return false;
  return (
    typeof value.accountId === "string" &&
    isOptionalString(value.appId) &&
    typeof value.hash === "string" &&
    typeof value.purpose === "string" &&
    typeof value.transformKey === "string" &&
    isOptionalString(value.mediaId) &&
    typeof value.url === "string" &&
    typeof value.createdAt === "string"
  );
}

function isPendingDraftCreate(value: unknown): value is PendingDraftCreate {
  if (!isRecord(value)) return false;
  return (
    typeof value.articleId === "string" &&
    value.platform === "wechat" &&
    typeof value.accountId === "string" &&
    typeof value.appId === "string" &&
    typeof value.operationId === "string" &&
    typeof value.buildHash === "string" &&
    typeof value.recordedAt === "string" &&
    typeof value.reason === "string"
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
    candidate.assetUploads.every(isAssetUploadRecord) &&
    (candidate.pendingCreates === undefined ||
      (Array.isArray(candidate.pendingCreates) && candidate.pendingCreates.every(isPendingDraftCreate)))
  );
}

function trimOperations(operations: OperationRecord[], maxEntries = 1000): OperationRecord[] {
  if (operations.length <= maxEntries) return operations;
  const running = operations.filter((item) => item.status === "running");
  const completed = operations.filter((item) => item.status !== "running");
  const keepCompleted = Math.max(0, maxEntries - running.length);
  return [...completed.slice(completed.length - keepCompleted), ...running];
}

function matchesAccountIdentity(
  candidate: { accountId: string; appId?: string },
  accountId: string,
  appId?: string,
): boolean {
  if (appId) {
    if (candidate.appId) return candidate.appId === appId;
    return candidate.accountId === accountId;
  }
  return candidate.accountId === accountId;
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
    return {
      ...parsed,
      pendingCreates: parsed.pendingCreates ?? [],
    };
  }

  private write(state: StateDocument): void {
    const normalized: StateDocument = {
      version: 1,
      operations: state.operations,
      draftDeliveries: state.draftDeliveries,
      assetUploads: state.assetUploads,
      ...(state.pendingCreates && state.pendingCreates.length > 0
        ? { pendingCreates: state.pendingCreates }
        : {}),
    };
    if (this.memory) {
      this.memory = structuredClone(normalized);
      return;
    }
    mkdirSync(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.${process.pid}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporary, `${JSON.stringify(normalized, null, 2)}\n`, { mode: 0o600 });
      renameSync(temporary, this.path);
    } catch (error) {
      try {
        rmSync(temporary, { force: true });
      } catch {
        // Ignore temporary cleanup error.
      }
      throw error;
    }
  }

  async withStateLock<T>(operation: () => Promise<T> | T): Promise<T> {
    if (this.memory) return await operation();
    return withFileLock(this.path, async () => await operation());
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
    state.operations = trimOperations([...state.operations, operation]);
    this.write(state);
    return operation;
  }

  finishOperation(id: string, error?: { code?: string; message: string; uncertain?: boolean }): void {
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
      ...(error?.uncertain ? { uncertain: true } : {}),
    };
    this.write(state);
  }

  listOperations(limit = 50): OperationRecord[] {
    return this.read()
      .operations.sort((left, right) => right.startedAt.localeCompare(left.startedAt))
      .slice(0, limit);
  }

  getDraftDelivery(
    articleId: string,
    platform: Platform,
    accountId: string,
    appId?: string,
  ): DraftReceipt | undefined {
    const deliveries = this.read().draftDeliveries.filter(
      (candidate) => candidate.articleId === articleId && candidate.platform === platform,
    );
    const stored =
      (appId ? deliveries.find((candidate) => candidate.appId === appId) : undefined) ??
      deliveries.find((candidate) => matchesAccountIdentity(candidate, accountId, appId));
    if (!stored) return undefined;
    return {
      ...stored,
      operationId: "stored",
      action: "updated",
    };
  }

  saveDraftDelivery(receipt: DraftReceipt, appId?: string): void {
    const state = this.read();
    this.applyDraftDelivery(state, receipt, appId);
    this.write(state);
  }

  commitDraftDelivery(receipt: DraftReceipt, operationId: string, appId?: string): void {
    const state = this.read();
    this.applyDraftDelivery(state, receipt, appId);
    if (appId && state.pendingCreates) {
      state.pendingCreates = state.pendingCreates.filter(
        (candidate) =>
          !(
            candidate.articleId === receipt.articleId &&
            candidate.platform === receipt.platform &&
            candidate.appId === appId
          ),
      );
    }
    const index = state.operations.findIndex((operation) => operation.id === operationId);
    if (index >= 0) {
      const operation = state.operations[index] as OperationRecord;
      state.operations[index] = {
        ...operation,
        status: "succeeded",
        finishedAt: new Date().toISOString(),
      };
    }
    this.write(state);
  }

  private applyDraftDelivery(state: StateDocument, receipt: DraftReceipt, appId?: string): void {
    const stored: StoredDraftDelivery = {
      articleId: receipt.articleId,
      platform: receipt.platform,
      accountId: receipt.accountId,
      ...(appId ? { appId } : {}),
      mediaId: receipt.mediaId,
      buildHash: receipt.buildHash,
      deliveredAt: receipt.deliveredAt,
    };
    const index = state.draftDeliveries.findIndex(
      (candidate) =>
        candidate.articleId === receipt.articleId &&
        candidate.platform === receipt.platform &&
        matchesAccountIdentity(candidate, receipt.accountId, appId),
    );
    if (index < 0) state.draftDeliveries.push(stored);
    else state.draftDeliveries[index] = stored;
  }

  getPendingCreate(articleId: string, platform: Platform, appId: string): PendingDraftCreate | undefined {
    return (this.read().pendingCreates ?? []).find(
      (candidate) =>
        candidate.articleId === articleId && candidate.platform === platform && candidate.appId === appId,
    );
  }

  recordPendingCreate(record: PendingDraftCreate): void {
    const state = this.read();
    const pendingCreates = state.pendingCreates ?? [];
    const index = pendingCreates.findIndex(
      (candidate) =>
        candidate.articleId === record.articleId &&
        candidate.platform === record.platform &&
        candidate.appId === record.appId,
    );
    if (index < 0) pendingCreates.push(record);
    else pendingCreates[index] = record;
    state.pendingCreates = pendingCreates;
    this.write(state);
  }

  clearPendingCreate(articleId: string, platform: Platform, appId: string): void {
    const state = this.read();
    state.pendingCreates = (state.pendingCreates ?? []).filter(
      (candidate) =>
        !(candidate.articleId === articleId && candidate.platform === platform && candidate.appId === appId),
    );
    this.write(state);
  }

  getAssetUpload(
    accountId: string,
    hash: string,
    purpose: string,
    transformKey: string,
    appId?: string,
  ): AssetUploadRecord | undefined {
    const uploads = this.read().assetUploads.filter(
      (candidate) =>
        candidate.hash === hash &&
        candidate.purpose === purpose &&
        candidate.transformKey === transformKey &&
        (purpose !== "cover" || typeof candidate.mediaId === "string"),
    );
    return (
      (appId ? uploads.find((candidate) => candidate.appId === appId) : undefined) ??
      uploads.find((candidate) => matchesAccountIdentity(candidate, accountId, appId))
    );
  }

  saveAssetUpload(record: AssetUploadRecord): void {
    const state = this.read();
    const index = state.assetUploads.findIndex(
      (candidate) =>
        candidate.hash === record.hash &&
        candidate.purpose === record.purpose &&
        candidate.transformKey === record.transformKey &&
        matchesAccountIdentity(candidate, record.accountId, record.appId),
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
  sourcePath: string;
  accountId: string;
  appId: string;
  buildHash: string;
  action: "create" | "update";
  uploads: number;
  reusedUploads: number;
  diagnostics: Diagnostic[];
}

export interface DraftPushConfirmation {
  confirmed: boolean;
  expectedBuildHash: string;
  expectedAppId?: string;
  expectedAction?: "create" | "update";
}

export interface FaFaServiceOptions {
  home?: string;
  exactRoot?: boolean;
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

function assetUploadCacheKey(asset: ResolvedAsset): string {
  return `${asset.purpose}:${asset.hash}:${asset.transformKey}`;
}

const ASSET_RESOLVE_CONCURRENCY = 6;

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const results: R[] = Array.from({ length: items.length });
  let nextIndex = 0;
  const workerCount = Math.min(limit, items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const index = nextIndex;
        nextIndex += 1;
        if (index >= items.length) return;
        results[index] = await mapper(items[index] as T);
      }
    }),
  );
  return results;
}

export class FaFaService {
  readonly project: LoadedProject;
  readonly state: FaFaStateStore;
  private readonly home: string;
  private readonly exactRoot: boolean;
  private readonly wechat: WechatDraftClient;
  private readonly assetFetcher: typeof fetch | undefined;
  private readonly exporter: ExportDocumentDependencies;

  private constructor(project: LoadedProject, state: FaFaStateStore, options: FaFaServiceOptions) {
    this.project = project;
    this.state = state;
    this.home = options.home ?? getFaFaHome(options.environment);
    this.exactRoot = Boolean(options.exactRoot);
    this.wechat = options.wechat ?? createDefaultWechatClient(this.home);
    this.assetFetcher = options.assetFetcher;
    this.exporter = options.exporter ?? {};
  }

  static async open(startPath = process.cwd(), options: FaFaServiceOptions = {}): Promise<FaFaService> {
    const project = options.exactRoot ? await loadProjectAtRoot(startPath) : await loadProject(startPath);
    const statePath = join(project.root, ".fafa", "state.json");
    return new FaFaService(project, new FaFaStateStore(statePath), options);
  }

  close(): void {
    this.state.close();
  }

  private async loadFreshProject(): Promise<LoadedProject> {
    return this.exactRoot ? loadProjectAtRoot(this.project.root) : loadProject(this.project.root);
  }

  async listArticles(): Promise<ArticleListItem[]> {
    const project = await this.loadFreshProject();
    const sources = await discoverArticles(project);
    return Promise.all(
      sources.map(async (source) => {
        const parsed = await parseArticle(project.root, source.sourcePath);
        return {
          id: parsed.manuscript.id,
          name: manuscriptDisplayName(parsed),
          path: source.inputPath,
        };
      }),
    );
  }

  async build(articleInput: string): Promise<BuildResult> {
    const project = await this.loadFreshProject();
    const source = await resolveArticleSource(project, articleInput);
    const parsed = await parseArticle(project.root, source.sourcePath);
    return this.buildParsed(project, source.articleDir, parsed);
  }

  async buildSource(markdown: string, sourceInput: string): Promise<BuildResult> {
    const project = await this.loadFreshProject();
    const source = await resolveArticleSource(project, sourceInput);
    const parsed = await parseArticleContent(project.root, source.articleDir, markdown, source.sourcePath);
    return this.buildParsed(project, source.articleDir, parsed);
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

  private async buildParsed(
    project: LoadedProject,
    articleDir: string,
    parsed: ParsedArticle,
  ): Promise<BuildResult> {
    const loadedMetadata = parseArticleMetadata(parsed.manuscript.frontmatter, parsed.manuscript.sourcePath);
    const metadata: ArticleMetadata = {
      ...loadedMetadata,
      theme: loadedMetadata.theme ?? project.config.defaults.theme,
      codeTheme: loadedMetadata.codeTheme ?? project.config.defaults.codeTheme,
      imageCaption: loadedMetadata.imageCaption ?? project.config.defaults.imageCaption,
      ...(loadedMetadata.author
        ? {}
        : project.config.defaults.author
          ? { author: project.config.defaults.author }
          : {}),
    };

    const assetResolveOptions = {
      projectRoot: project.root,
      ...(this.assetFetcher ? { fetcher: this.assetFetcher } : {}),
    };
    const [resolvedArticleAssets, theme, renderPreparation] = await Promise.all([
      mapWithConcurrency(parsed.assets, ASSET_RESOLVE_CONCURRENCY, (reference) =>
        resolveAsset(reference, assetResolveOptions),
      ),
      resolveWechatTheme(project.root, metadata.theme ?? "default"),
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
          createCoverReference(project.root, articleDir, metadata.cover),
          assetResolveOptions,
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
        miniprograms: project.config.miniprograms,
      }),
      renderWechatArticle(parsed, metadata, {
        theme,
        preparation: renderPreparation,
        assets,
        assetUrls: previewUrls,
        assetHashes: hashes,
        includeSourceLocations: true,
        miniprograms: project.config.miniprograms,
      }),
    ]);
    return {
      project,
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

  private async resolveDeliveryAccount(
    accountId?: string,
  ): Promise<{ id: string; name: string; appId: string; appSecret: string }> {
    const config = await loadUserConfig(this.home);
    const resolvedId = accountId ?? config.defaultAccount;
    if (!resolvedId) {
      throw new FaFaError(
        "CREDENTIAL_MISSING",
        "No WeChat account selected and no default account is configured",
      );
    }
    const account = config.accounts.find((candidate) => candidate.id === resolvedId);
    if (!account) {
      throw new FaFaError("CREDENTIAL_MISSING", `Account ${resolvedId} is not configured`);
    }
    return {
      id: account.id,
      name: account.name,
      appId: account.appId,
      appSecret: account.appSecret,
    };
  }

  private async checkDuplicateArticleId(
    project: LoadedProject,
    currentSourcePath: string,
    articleId: string,
  ): Promise<Diagnostic[]> {
    let sources: Awaited<ReturnType<typeof discoverArticles>>;
    try {
      sources = await discoverArticles(project);
    } catch {
      return [];
    }
    const duplicates: string[] = [];
    for (const candidate of sources) {
      if (candidate.sourcePath === currentSourcePath) continue;
      try {
        const parsed = await parseArticle(project.root, candidate.sourcePath);
        if (parsed.manuscript.id === articleId) {
          duplicates.push(relative(project.root, candidate.sourcePath));
        }
      } catch {
        // Ignore unrelated malformed articles when checking ID collisions.
      }
    }
    if (duplicates.length === 0) return [];
    const currentRel = relative(project.root, currentSourcePath);
    return [
      {
        code: "DUPLICATE_ARTICLE_ID",
        severity: "error",
        message: `Duplicate article id "${articleId}" found in ${currentRel} and ${duplicates.join(", ")}`,
        location: { file: currentSourcePath },
        hint: "Assign distinct front matter `id` values so separate articles do not overwrite the same WeChat draft.",
      },
    ];
  }

  async planDraftPush(articleInput: string, accountId?: string): Promise<DraftPushPlan> {
    const [build, account] = await Promise.all([
      this.build(articleInput),
      this.resolveDeliveryAccount(accountId),
    ]);
    const duplicateDiagnostics = await this.checkDuplicateArticleId(
      build.project,
      build.parsed.manuscript.sourcePath,
      build.parsed.manuscript.id,
    );
    const diagnostics = [...build.artifact.diagnostics, ...duplicateDiagnostics];
    const previous = this.state.getDraftDelivery(
      build.parsed.manuscript.id,
      "wechat",
      account.id,
      account.appId,
    );
    let uploads = 0;
    let reusedUploads = 0;
    const seenAssets = new Set<string>();
    for (const asset of build.assets) {
      const cacheKey = assetUploadCacheKey(asset);
      if (seenAssets.has(cacheKey)) {
        reusedUploads += 1;
        continue;
      }
      seenAssets.add(cacheKey);
      const cached = this.state.getAssetUpload(
        account.id,
        asset.hash,
        asset.purpose,
        asset.transformKey,
        account.appId,
      );
      if (cached) reusedUploads += 1;
      else uploads += 1;
    }
    return {
      articleId: build.parsed.manuscript.id,
      sourcePath: build.parsed.manuscript.sourcePath,
      accountId: account.id,
      appId: account.appId,
      buildHash: build.artifact.buildHash,
      action: previous ? "update" : "create",
      uploads,
      reusedUploads,
      diagnostics,
    };
  }

  async probeAccount(accountId: string): Promise<WechatCapabilityProbe> {
    const credential = await resolveWechatCredential(accountId, this.home);
    return this.wechat.probeDraftCapability(credential);
  }

  private deliveryLockPath(appId: string, articleId: string): string {
    const hash = createHash("sha256")
      .update(`${this.project.root}\0${appId}\0${articleId}`)
      .digest("hex")
      .slice(0, 24);
    return join(this.project.root, ".fafa", "locks", `draft-${hash}`);
  }

  async pushDraft(
    articleInput: string,
    accountId?: string,
    confirmation?: DraftPushConfirmation,
  ): Promise<DraftReceipt> {
    if (!confirmation?.confirmed || !confirmation.expectedBuildHash.trim()) {
      throw new FaFaError(
        "CHECK_FAILED",
        "Explicit user confirmation and expectedBuildHash from preflight are required before pushing a WeChat draft.",
      );
    }

    const initialAccount = await this.resolveDeliveryAccount(accountId);
    const initialProject = await this.loadFreshProject();
    const initialSource = await resolveArticleSource(initialProject, articleInput);
    const initialParsed = await parseArticle(initialProject.root, initialSource.sourcePath);
    const lockTarget = this.deliveryLockPath(initialAccount.appId, initialParsed.manuscript.id);

    return withFileLock(lockTarget, async () => {
      const [build, account] = await Promise.all([
        this.build(articleInput),
        this.resolveDeliveryAccount(accountId),
      ]);
      const duplicateDiagnostics = await this.checkDuplicateArticleId(
        build.project,
        build.parsed.manuscript.sourcePath,
        build.parsed.manuscript.id,
      );
      const diagnostics = [...build.artifact.diagnostics, ...duplicateDiagnostics];
      if (hasErrors(diagnostics)) {
        throw new FaFaError("CHECK_FAILED", "Article failed validation", { diagnostics });
      }
      if (build.artifact.buildHash !== confirmation.expectedBuildHash.trim()) {
        throw new FaFaError(
          "STALE_BUILD",
          "Source content, configuration, or assets changed after preflight. Run preflight again and confirm the updated build.",
        );
      }
      if (confirmation.expectedAppId && confirmation.expectedAppId !== account.appId) {
        throw new FaFaError(
          "STALE_BUILD",
          "Target account AppID changed after preflight. Run preflight again before pushing.",
        );
      }

      const previous = this.state.getDraftDelivery(
        build.parsed.manuscript.id,
        "wechat",
        account.id,
        account.appId,
      );
      const plannedAction: "create" | "update" = previous ? "update" : "create";
      if (confirmation.expectedAction && confirmation.expectedAction !== plannedAction) {
        throw new FaFaError(
          "STALE_BUILD",
          "Draft delivery action changed after preflight. Run preflight again before pushing.",
        );
      }

      if (!previous) {
        const uncertain = this.state.getPendingCreate(build.parsed.manuscript.id, "wechat", account.appId);
        if (uncertain) {
          throw new FaFaError(
            "DELIVERY_FAILED",
            `Previous draft creation for ${build.parsed.manuscript.id} ended with an uncertain remote outcome (${uncertain.recordedAt}). Verify the WeChat Draft Box before retrying to avoid duplicate drafts.`,
            { uncertainCreate: uncertain },
          );
        }
      }

      const hashes = new Map(build.assets.map((asset) => [asset.id, asset.hash]));
      const placeholderUrls = new Map(
        build.assets
          .filter((asset) => asset.purpose === "inline")
          .map((asset) => [asset.id, `https://mmbiz.qpic.cn/fafa-preflight/${asset.hash.slice(0, 16)}`]),
      );
      const preflightFinal = await renderWechatArticle(build.parsed, build.metadata, {
        theme: build.theme,
        preparation: build.renderPreparation,
        assets: build.assets,
        assetUrls: placeholderUrls,
        final: true,
        assetHashes: hashes,
        miniprograms: build.project.config.miniprograms,
      });
      if (hasErrors(preflightFinal.diagnostics)) {
        throw new FaFaError("CHECK_FAILED", "Final WeChat HTML failed validation", {
          diagnostics: preflightFinal.diagnostics,
        });
      }

      const operationId = randomUUID();
      await this.state.withStateLock(() => {
        this.state.startOperation({
          id: operationId,
          type: "wechat.draft.push",
          articleId: build.parsed.manuscript.id,
          accountId: account.id,
        });
      });

      const credential = { appId: account.appId, appSecret: account.appSecret };
      try {
        const inlineUrls = new Map<string, string>();
        let coverMediaId: string | undefined;
        const uploadedInBatch = new Map<string, { url: string; mediaId?: string }>();
        for (const asset of build.assets) {
          const cacheKey = assetUploadCacheKey(asset);
          const batchCached = uploadedInBatch.get(cacheKey);
          const storedCached =
            batchCached ??
            this.state.getAssetUpload(
              account.id,
              asset.hash,
              asset.purpose,
              asset.transformKey,
              account.appId,
            );
          const upload =
            storedCached ??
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
          uploadedInBatch.set(cacheKey, {
            url: upload.url,
            ...(mediaId ? { mediaId } : {}),
          });
          if (!storedCached) {
            await this.state.withStateLock(() => {
              this.state.saveAssetUpload({
                accountId: account.id,
                appId: account.appId,
                hash: asset.hash,
                purpose: asset.purpose,
                transformKey: asset.transformKey,
                ...(mediaId ? { mediaId } : {}),
                url: upload.url,
                createdAt: new Date().toISOString(),
              });
            });
          }
          if (asset.purpose === "inline") inlineUrls.set(asset.id, upload.url);
          if (asset.id === build.cover.id) coverMediaId = mediaId;
        }
        if (!coverMediaId) throw new FaFaError("DELIVERY_FAILED", "Cover upload produced no media_id");

        const finalArtifact = await renderWechatArticle(build.parsed, build.metadata, {
          theme: build.theme,
          preparation: build.renderPreparation,
          assets: build.assets,
          assetUrls: inlineUrls,
          final: true,
          assetHashes: hashes,
          miniprograms: build.project.config.miniprograms,
        });
        if (hasErrors(finalArtifact.diagnostics)) {
          throw new FaFaError("CHECK_FAILED", "Final WeChat HTML failed validation", {
            diagnostics: finalArtifact.diagnostics,
          });
        }

        const current = await this.build(articleInput);
        if (current.artifact.buildHash !== build.artifact.buildHash) {
          throw new FaFaError(
            "STALE_BUILD",
            "Source content, configuration, or assets changed while the draft was uploading",
          );
        }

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
          try {
            mediaId = await this.wechat.createDraft(credential, article);
          } catch (createError) {
            const isUncertain = createError instanceof FaFaError && createError.details?.uncertain === true;
            if (isUncertain) {
              await this.state.withStateLock(() => {
                this.state.recordPendingCreate({
                  articleId: build.parsed.manuscript.id,
                  platform: "wechat",
                  accountId: account.id,
                  appId: account.appId,
                  operationId,
                  buildHash: finalArtifact.buildHash,
                  recordedAt: new Date().toISOString(),
                  reason: createError.message,
                });
              });
            }
            throw createError;
          }
          action = "created";
        }

        const receipt: DraftReceipt = {
          operationId,
          articleId: build.parsed.manuscript.id,
          accountId: account.id,
          platform: "wechat",
          mediaId,
          buildHash: finalArtifact.buildHash,
          action,
          deliveredAt: new Date().toISOString(),
        };
        await this.state.withStateLock(() => {
          this.state.commitDraftDelivery(receipt, operationId, account.appId);
        });
        return receipt;
      } catch (error) {
        const uncertain = error instanceof FaFaError && error.details?.uncertain === true;
        try {
          await this.state.withStateLock(() => {
            this.state.finishOperation(operationId, {
              message: error instanceof Error ? error.message : String(error),
              ...(error instanceof FaFaError ? { code: error.code } : {}),
              ...(uncertain ? { uncertain: true } : {}),
            });
          });
        } catch {
          // Never let secondary state-write failures mask the primary delivery error.
        }
        throw error;
      }
    });
  }
}
