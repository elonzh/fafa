import { randomUUID } from "node:crypto";
import { access, readFile, rename, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import {
  type BuildResult,
  FaFaService,
  type FaFaServiceOptions,
  inspectExportBrowser,
  installExportBrowser,
} from "@fafa/application";
import {
  createProject,
  getFaFaHome,
  loadUserConfig,
  removeAccount,
  resolveInsideProject,
  resolveWechatCredential,
  setProjectDefaultCodeTheme,
  setProjectDefaultImageCaption,
  setProjectDefaultTheme,
  toPublicUserConfig,
  upsertAccount,
} from "@fafa/config";
import { FaFaError, hasErrors } from "@fafa/domain";
import { type BrowserRuntimeStatus, exportFilename } from "@fafa/exporter";
import {
  listCodeHighlightThemes,
  listImageCaptionModes,
  listWechatThemePresets,
  resolveCodeHighlightTheme,
  resolveImageCaptionMode,
  resolveWechatTheme,
} from "@fafa/renderer-wechat";
import { createDefaultWechatClient } from "@fafa/wechat-adapter";
import type { OrcaWorkerApi } from "orca/worker";
import {
  chunkText,
  EXPORT_INLINE_BYTE_LIMIT,
  isMissingBrowserError,
  PREVIEW_INLINE_BYTE_LIMIT,
  setFrontmatterCodeTheme,
  setFrontmatterImageCaption,
  setFrontmatterTheme,
} from "./model.ts";
import { createOrcaTranslator, resolveOrcaLocale } from "./panel-i18n.ts";
import type {
  OrcaBrowserStatusSummary,
  OrcaCheckArticleResult,
  OrcaDraftPlanResult,
  OrcaDraftPushResult,
  OrcaExportAppearance,
  OrcaExportArticleResult,
  OrcaExportFormat,
  OrcaFocusedWorkspace,
  OrcaInstallBrowserResult,
  OrcaPluginSettingsSummary,
  OrcaPreviewBuildResult,
  OrcaProbeAccountResult,
  OrcaProjectSummary,
  OrcaUpsertAccountInput,
  OrcaWorkspaceState,
} from "./protocol.ts";

const STORAGE_ACTIVE_PROJECT = "fafa.activeProjectRoot";
const STORAGE_SELECTED_ARTICLES = "fafa.selectedArticles";
const STORAGE_SELECTED_ACCOUNTS = "fafa.selectedAccounts";
const MAX_PREVIEW_CHUNK_CACHE = 4;

interface OrcaWorkspaceRow {
  id: string;
  kind: "worktree" | "folder";
  name: string;
  path: string;
  hostId: string | null;
}

export type OrcaWechatClient = NonNullable<FaFaServiceOptions["wechat"]>;

export interface FaFaOrcaDependencies {
  openService?: (root: string, options: FaFaServiceOptions) => Promise<FaFaService>;
  createWechatClient?: (home: string) => OrcaWechatClient;
  inspectBrowser?: (home: string, browserPath?: string) => Promise<BrowserRuntimeStatus>;
  installBrowser?: (home: string) => Promise<BrowserRuntimeStatus>;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function isLocalHostId(hostId: string | null | undefined): boolean {
  return hostId === null || hostId === undefined || hostId === "local";
}

function toStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") result[key] = entry;
  }
  return result;
}

function toBrowserSummary(status: BrowserRuntimeStatus): OrcaBrowserStatusSummary {
  if (status.status !== "ready") {
    return { available: false, source: status.source };
  }
  return {
    available: true,
    source: status.source,
    ...(status.executablePath ? { executablePath: status.executablePath } : {}),
    ...(status.channel ? { channel: status.channel } : {}),
  };
}

function mimeTypeForFormat(format: OrcaExportFormat): string {
  if (format === "html") return "text/html; charset=utf-8";
  if (format === "pdf") return "application/pdf";
  return "image/png";
}

function errorMessage(error: unknown): string {
  if (error instanceof FaFaError) return `${error.code}: ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}

export class FaFaOrcaController {
  private readonly openService: (root: string, options: FaFaServiceOptions) => Promise<FaFaService>;
  private readonly createWechatClient: (home: string) => OrcaWechatClient;
  private readonly inspectBrowserFn: (home: string, browserPath?: string) => Promise<BrowserRuntimeStatus>;
  private readonly installBrowserFn: (home: string) => Promise<BrowserRuntimeStatus>;
  private readonly previewChunks = new Map<string, string[]>();

  constructor(
    private readonly orca: OrcaWorkerApi,
    dependencies: FaFaOrcaDependencies = {},
  ) {
    this.openService = dependencies.openService ?? ((root, options) => FaFaService.open(root, options));
    this.createWechatClient = dependencies.createWechatClient ?? ((home) => createDefaultWechatClient(home));
    this.inspectBrowserFn =
      dependencies.inspectBrowser ??
      ((home, browserPath) => inspectExportBrowser(home, browserPath ? { browserPath } : {}));
    this.installBrowserFn = dependencies.installBrowser ?? ((home) => installExportBrowser(home));
  }

  private async readSettings(): Promise<OrcaPluginSettingsSummary> {
    const raw = await this.orca.settings.get();
    const homeRaw = typeof raw.home === "string" ? raw.home.trim() : "";
    const browserPath = typeof raw.browserPath === "string" ? raw.browserPath.trim() : "";
    const limitRaw = typeof raw.operationLimit === "number" ? raw.operationLimit : 50;
    const operationLimit = Math.min(500, Math.max(1, Math.trunc(limitRaw)));
    const autoRefreshPreview = typeof raw.autoRefreshPreview === "boolean" ? raw.autoRefreshPreview : true;
    return {
      home: homeRaw ? resolve(homeRaw) : getFaFaHome(),
      browserPath,
      operationLimit,
      autoRefreshPreview,
    };
  }

  private async withService<T>(root: string, fn: (service: FaFaService) => Promise<T>): Promise<T> {
    const settings = await this.readSettings();
    const service = await this.openService(root, {
      home: settings.home,
      wechat: this.createWechatClient(settings.home),
    });
    try {
      return await fn(service);
    } finally {
      service.close();
    }
  }

  private async listLocalWorkspaces(): Promise<{
    focusedId: string | null;
    focusedName: string | null;
    workspaces: OrcaWorkspaceRow[];
  }> {
    let focusedId: string | null = null;
    let focusedName: string | null = null;
    try {
      const context = await this.orca.host.call("workspace.readContext");
      if (context) {
        focusedId = context.workspaceId ?? null;
        focusedName = context.displayName;
      }
    } catch (error) {
      this.orca.log(`workspace.readContext unavailable: ${errorMessage(error)}`);
    }

    let workspaces: OrcaWorkspaceRow[] = [];
    try {
      const listed = await this.orca.host.call("workspace.list");
      workspaces = listed.workspaces
        .filter((item) => isLocalHostId(item.hostId) && Boolean(item.path))
        .map((item) => ({
          id: item.id,
          kind: item.kind,
          name: item.name || basename(item.path) || item.path,
          path: resolve(item.path),
          hostId: item.hostId,
        }));
    } catch (error) {
      this.orca.log(`workspace.list unavailable: ${errorMessage(error)}`);
    }

    return { focusedId, focusedName, workspaces };
  }

  private async discoverProjects(): Promise<{
    focusedWorkspace: OrcaFocusedWorkspace | null;
    projects: OrcaProjectSummary[];
    workspaceIdByRoot: Map<string, string>;
  }> {
    const { focusedId, focusedName, workspaces } = await this.listLocalWorkspaces();
    const workspaceIdByRoot = new Map<string, string>();
    const uniqueByRoot = new Map<string, OrcaWorkspaceRow>();
    for (const workspace of workspaces) {
      if (!uniqueByRoot.has(workspace.path)) {
        uniqueByRoot.set(workspace.path, workspace);
        workspaceIdByRoot.set(workspace.path, workspace.id);
      }
    }

    const candidates = [...uniqueByRoot.values()];
    const hasConfigFlags = await Promise.all(
      candidates.map((workspace) => fileExists(join(workspace.path, "fafa.config.yaml"))),
    );

    const projects: OrcaProjectSummary[] = [];
    for (let index = 0; index < candidates.length; index += 1) {
      const workspace = candidates[index];
      if (!workspace || !hasConfigFlags[index]) continue;
      try {
        const snapshot = await this.withService(workspace.path, async (service) => ({
          root: workspace.path,
          workspaceId: workspace.id,
          name: workspace.name,
          contentDirs: service.project.config.contentDirs,
          theme: service.project.config.defaults.theme,
          codeTheme: service.project.config.defaults.codeTheme,
          imageCaption: service.project.config.defaults.imageCaption,
          articles: await service.listArticles(),
        }));
        projects.push(snapshot);
      } catch (error) {
        this.orca.log(`Failed to read FaFa project at ${workspace.path}: ${errorMessage(error)}`);
      }
    }

    const focusedRow = focusedId ? workspaces.find((item) => item.id === focusedId) : undefined;
    let focusedWorkspace: OrcaFocusedWorkspace | null = null;
    if (focusedRow) {
      const hasConfig = projects.some((project) => project.root === focusedRow.path);
      focusedWorkspace = {
        id: focusedRow.id,
        name: focusedRow.name,
        path: focusedRow.path,
        hasConfig,
      };
    } else if (focusedName) {
      focusedWorkspace = {
        id: focusedId,
        name: focusedName,
        path: null,
        hasConfig: false,
      };
    }

    return { focusedWorkspace, projects, workspaceIdByRoot };
  }

  private async readStoredActiveProject(): Promise<string | null> {
    const value = await this.orca.storage.get(STORAGE_ACTIVE_PROJECT);
    return typeof value === "string" && value ? value : null;
  }

  private async readSelectedArticles(): Promise<Record<string, string>> {
    return toStringRecord(await this.orca.storage.get(STORAGE_SELECTED_ARTICLES));
  }

  private async readSelectedAccounts(): Promise<Record<string, string>> {
    return toStringRecord(await this.orca.storage.get(STORAGE_SELECTED_ACCOUNTS));
  }

  private async updateStatusBar(state: OrcaWorkspaceState, localeInput?: string): Promise<void> {
    const t = createOrcaTranslator(localeInput);
    const activeProject = state.projects.find((project) => project.root === state.activeProjectRoot);
    try {
      await this.orca.host.call("statusBar.update", {
        id: "fafa-status",
        text: activeProject
          ? t("status.ready", { count: activeProject.articles.length })
          : t("status.noProject"),
        tone: activeProject ? "accent" : "neutral",
        tooltip: activeProject
          ? t("status.projectTooltip", {
              name: activeProject.name,
              count: activeProject.articles.length,
            })
          : t("status.tooltip"),
      });
    } catch {
      // Status bar updates are desktop-only; ignore when unavailable.
    }
  }

  private async notify(title: string, body?: string): Promise<void> {
    try {
      await this.orca.host.call("notifications.show", body ? { title, body } : { title });
    } catch {
      // Ignore notification delivery failures in headless environments.
    }
  }

  private postStateChanged(
    state: Pick<OrcaWorkspaceState, "activeProjectRoot" | "selectedArticlePath">,
    reason: string,
  ): void {
    this.orca.panels.post("fafa.stateChanged", {
      activeProjectRoot: state.activeProjectRoot,
      selectedArticlePath: state.selectedArticlePath,
      reason,
    });
  }

  async getState(localeInput?: string): Promise<OrcaWorkspaceState> {
    const locale = resolveOrcaLocale(localeInput);
    const settings = await this.readSettings();
    const [{ focusedWorkspace, projects }, storedRoot, selectedArticles, selectedAccounts, userConfig] =
      await Promise.all([
        this.discoverProjects(),
        this.readStoredActiveProject(),
        this.readSelectedArticles(),
        this.readSelectedAccounts(),
        loadUserConfig(settings.home),
      ]);

    const focusedProjectRoot =
      focusedWorkspace?.path && projects.some((project) => project.root === focusedWorkspace.path)
        ? focusedWorkspace.path
        : null;
    const activeProjectRoot =
      focusedProjectRoot ??
      (storedRoot && projects.some((project) => project.root === storedRoot) ? storedRoot : null) ??
      projects[0]?.root ??
      null;

    if (activeProjectRoot !== storedRoot) {
      if (activeProjectRoot) await this.orca.storage.set(STORAGE_ACTIVE_PROJECT, activeProjectRoot);
      else await this.orca.storage.delete(STORAGE_ACTIVE_PROJECT);
    }

    const activeProject = projects.find((project) => project.root === activeProjectRoot) ?? null;
    let selectedArticlePath: string | null = null;
    if (activeProject) {
      const remembered = selectedArticles[activeProject.root];
      const matchesRemembered =
        remembered && activeProject.articles.some((article) => article.path === remembered);
      selectedArticlePath = matchesRemembered ? remembered : (activeProject.articles[0]?.path ?? null);
    }

    const publicAccounts = toPublicUserConfig(userConfig);
    const projectAccount = activeProjectRoot ? selectedAccounts[activeProjectRoot] : undefined;
    const validProjectAccount =
      projectAccount && publicAccounts.accounts.some((account) => account.id === projectAccount)
        ? projectAccount
        : undefined;
    const selectedAccountId =
      validProjectAccount ?? publicAccounts.defaultAccount ?? publicAccounts.accounts[0]?.id ?? null;

    let operations: OrcaWorkspaceState["operations"] = [];
    if (activeProjectRoot) {
      try {
        operations = await this.withService(activeProjectRoot, async (service) =>
          service.state.listOperations(settings.operationLimit),
        );
      } catch (error) {
        this.orca.log(`Failed to read operations for ${activeProjectRoot}: ${errorMessage(error)}`);
      }
    }

    let browser: OrcaBrowserStatusSummary | null = null;
    try {
      browser = toBrowserSummary(
        await this.inspectBrowserFn(settings.home, settings.browserPath || undefined),
      );
    } catch {
      browser = null;
    }

    const state: OrcaWorkspaceState = {
      focusedWorkspace,
      projects,
      activeProjectRoot,
      selectedArticlePath,
      accounts: {
        defaultAccount: publicAccounts.defaultAccount ?? null,
        items: publicAccounts.accounts,
      },
      selectedAccountId,
      operations,
      presets: {
        themes: listWechatThemePresets(locale).map((theme) => ({
          id: theme.id,
          name: theme.name,
          description: theme.description,
        })),
        codeThemes: listCodeHighlightThemes(locale).map((theme) => ({
          id: theme.id,
          name: theme.name,
        })),
        imageCaptions: listImageCaptionModes(locale).map((mode) => ({
          id: mode.id,
          name: mode.name,
          description: mode.description,
        })),
      },
      browser,
      settings,
    };

    await this.updateStatusBar(state, locale);
    return state;
  }

  async refresh(localeInput?: string, reason = "refresh"): Promise<OrcaWorkspaceState> {
    const state = await this.getState(localeInput);
    this.postStateChanged(state, reason);
    return state;
  }

  async selectProject(root: string, localeInput?: string): Promise<OrcaWorkspaceState> {
    const resolved = resolve(root);
    await this.orca.storage.set(STORAGE_ACTIVE_PROJECT, resolved);
    return this.refresh(localeInput, "selectProject");
  }

  async selectArticle(root: string, articlePath: string, localeInput?: string): Promise<OrcaWorkspaceState> {
    const resolvedRoot = resolve(root);
    const articles = await this.readSelectedArticles();
    articles[resolvedRoot] = articlePath;
    await this.orca.storage.set(STORAGE_ACTIVE_PROJECT, resolvedRoot);
    await this.orca.storage.set(STORAGE_SELECTED_ARTICLES, articles);
    const state = await this.getState(localeInput);
    this.postStateChanged(state, "selectArticle");
    this.orca.panels.post("fafa.previewRequested", { root: resolvedRoot, articlePath });
    return state;
  }

  async initLibrary(rootInput?: string, localeInput?: string): Promise<OrcaWorkspaceState> {
    const t = createOrcaTranslator(localeInput);
    let targetRoot = rootInput ? resolve(rootInput) : null;
    if (!targetRoot) {
      const { focusedWorkspace } = await this.discoverProjects();
      targetRoot = focusedWorkspace?.path ?? null;
    }
    if (!targetRoot) {
      throw new FaFaError("PROJECT_NOT_FOUND", t("error.noWorkspace"));
    }
    await createProject(targetRoot);
    await this.orca.storage.set(STORAGE_ACTIVE_PROJECT, targetRoot);
    const state = await this.refresh(localeInput, "initLibrary");
    await this.notify("FaFa", `Initialized fafa.config.yaml in ${basename(targetRoot)}`);
    return state;
  }

  private async resolveWorkspaceIdForRoot(root: string): Promise<string | null> {
    const { workspaceIdByRoot } = await this.discoverProjects();
    return workspaceIdByRoot.get(resolve(root)) ?? null;
  }

  async openConfig(rootInput?: string): Promise<{ opened: boolean; path: string }> {
    const root = rootInput ? resolve(rootInput) : await this.readStoredActiveProject();
    if (!root) {
      throw new FaFaError("PROJECT_NOT_FOUND", createOrcaTranslator()("error.noProject"));
    }
    const configPath = join(root, "fafa.config.yaml");
    const workspaceId = await this.resolveWorkspaceIdForRoot(root);
    if (!workspaceId) return { opened: false, path: configPath };
    await this.orca.host.call("editor.open", { workspaceId, path: "fafa.config.yaml" });
    return { opened: true, path: configPath };
  }

  async openArticle(root: string, articlePath: string): Promise<{ opened: boolean; path: string }> {
    const resolvedRoot = resolve(root);
    const fullPath = resolveInsideProject(resolvedRoot, articlePath);
    const workspaceId = await this.resolveWorkspaceIdForRoot(resolvedRoot);
    if (!workspaceId) return { opened: false, path: fullPath };
    await this.orca.host.call("editor.open", { workspaceId, path: articlePath });
    return { opened: true, path: fullPath };
  }

  async setProjectDefaults(input: {
    root: string;
    theme?: string;
    codeTheme?: string;
    imageCaption?: string;
    locale?: string;
  }): Promise<OrcaWorkspaceState> {
    const locale = resolveOrcaLocale(input.locale);
    const resolvedRoot = resolve(input.root);
    if (input.theme !== undefined) {
      const theme = await resolveWechatTheme(resolvedRoot, input.theme, locale);
      await setProjectDefaultTheme(resolvedRoot, theme.reference);
    }
    if (input.codeTheme !== undefined) {
      const codeTheme = resolveCodeHighlightTheme(input.codeTheme, locale);
      await setProjectDefaultCodeTheme(resolvedRoot, codeTheme.id);
    }
    if (input.imageCaption !== undefined) {
      const mode = resolveImageCaptionMode(input.imageCaption);
      await setProjectDefaultImageCaption(resolvedRoot, mode);
    }
    return this.refresh(locale, "projectDefaults");
  }

  async setArticleOption(input: {
    root: string;
    articlePath: string;
    field: "theme" | "codeTheme" | "imageCaption";
    value: string;
    locale?: string;
  }): Promise<OrcaPreviewBuildResult> {
    const locale = resolveOrcaLocale(input.locale);
    const t = createOrcaTranslator(locale);
    const resolvedRoot = resolve(input.root);
    const fullPath = resolveInsideProject(resolvedRoot, input.articlePath);
    const current = await readFile(fullPath, "utf8");
    let updated: string;

    if (input.field === "theme") {
      const theme = await resolveWechatTheme(resolvedRoot, input.value, locale);
      updated = setFrontmatterTheme(current, theme.reference, t);
    } else if (input.field === "codeTheme") {
      const codeTheme = resolveCodeHighlightTheme(input.value, locale);
      updated = setFrontmatterCodeTheme(current, codeTheme.id, t);
    } else {
      const caption = resolveImageCaptionMode(input.value);
      updated = setFrontmatterImageCaption(current, caption, t);
    }

    if (updated !== current) {
      const tempPath = `${fullPath}.${process.pid}.tmp`;
      await writeFile(tempPath, updated, "utf8");
      await rename(tempPath, fullPath);
    }

    const preview = await this.buildPreview(resolvedRoot, input.articlePath, locale);
    this.postStateChanged(
      { activeProjectRoot: resolvedRoot, selectedArticlePath: input.articlePath },
      `article.${input.field}`,
    );
    this.orca.panels.post("fafa.previewRequested", { root: resolvedRoot, articlePath: input.articlePath });
    return preview;
  }

  async checkArticle(root: string, articlePath: string): Promise<OrcaCheckArticleResult> {
    const resolvedRoot = resolve(root);
    const build = await this.withService(resolvedRoot, (service) => service.build(articlePath));
    const diagnostics = build.artifact.diagnostics.map((item) => ({
      code: item.code,
      severity: item.severity,
      message: item.message,
      ...(item.location?.line !== undefined ? { line: item.location.line } : {}),
    }));
    const errorCount = diagnostics.filter((item) => item.severity === "error").length;
    const warningCount = diagnostics.filter((item) => item.severity === "warning").length;
    return {
      root: resolvedRoot,
      articlePath,
      articleId: build.parsed.manuscript.id,
      title: build.metadata.title,
      buildHash: build.artifact.buildHash,
      ok: !hasErrors(build.artifact.diagnostics),
      errorCount,
      warningCount,
      diagnostics,
    };
  }

  private packPreviewResult(
    root: string,
    articlePath: string,
    build: BuildResult,
    localeInput?: string,
  ): OrcaPreviewBuildResult {
    const locale = resolveOrcaLocale(localeInput);
    const presetName = listWechatThemePresets(locale).find(
      (preset) => preset.id === build.theme.reference,
    )?.name;
    const base: OrcaPreviewBuildResult = {
      root,
      articlePath,
      articleId: build.parsed.manuscript.id,
      title: build.metadata.title,
      buildHash: build.artifact.buildHash,
      theme: {
        reference: build.theme.reference,
        name: presetName ?? build.theme.name,
        description: build.theme.description,
      },
      codeTheme: {
        id: build.codeTheme.id,
        name: build.codeTheme.name,
      },
      imageCaption: build.metadata.imageCaption ?? "none",
      diagnostics: build.artifact.diagnostics.map((item) => ({
        code: item.code,
        severity: item.severity,
        message: item.message,
        ...(item.location?.line !== undefined ? { line: item.location.line } : {}),
      })),
    };

    if (Buffer.byteLength(build.previewHtml, "utf8") <= PREVIEW_INLINE_BYTE_LIMIT) {
      return { ...base, inlineHtml: build.previewHtml };
    }

    const chunks = chunkText(build.previewHtml);
    const token = randomUUID();
    this.previewChunks.set(token, chunks);
    while (this.previewChunks.size > MAX_PREVIEW_CHUNK_CACHE) {
      const oldestKey = this.previewChunks.keys().next().value;
      if (oldestKey) this.previewChunks.delete(oldestKey);
    }
    return {
      ...base,
      chunkToken: token,
      chunkCount: chunks.length,
    };
  }

  async buildPreview(
    rootInput?: string,
    articlePathInput?: string,
    localeInput?: string,
  ): Promise<OrcaPreviewBuildResult> {
    let root = rootInput ? resolve(rootInput) : null;
    let articlePath = articlePathInput ?? null;

    if (!root || !articlePath) {
      const state = await this.getState(localeInput);
      root = root ?? state.activeProjectRoot;
      articlePath = articlePath ?? state.selectedArticlePath;
    }
    if (!root) {
      throw new FaFaError("PROJECT_NOT_FOUND", createOrcaTranslator(localeInput)("error.noProject"));
    }
    if (!articlePath) {
      throw new FaFaError("ARTICLE_NOT_FOUND", createOrcaTranslator(localeInput)("error.noArticle"));
    }

    const build = await this.withService(root, (service) => service.build(articlePath));
    return this.packPreviewResult(root, articlePath, build, localeInput);
  }

  getPreviewChunk(token: string, index: number): { chunk: string } {
    const chunks = this.previewChunks.get(token);
    if (!chunks || index < 0 || index >= chunks.length) {
      throw new FaFaError("CONFIG_INVALID", "Preview chunk expired or out of range");
    }
    return { chunk: chunks[index] ?? "" };
  }

  async exportArticle(input: {
    root: string;
    articlePath: string;
    format: OrcaExportFormat;
    appearance: OrcaExportAppearance;
    returnInline?: boolean;
  }): Promise<OrcaExportArticleResult> {
    const resolvedRoot = resolve(input.root);
    const settings = await this.readSettings();
    try {
      const exported = await this.withService(resolvedRoot, (service) =>
        service.exportArticle(input.articlePath, {
          format: input.format,
          appearance: input.appearance,
          ...(settings.browserPath ? { browserPath: settings.browserPath } : {}),
        }),
      );
      const filename = exportFilename(exported.articleId, input.format, input.appearance);
      const outputPath = join(resolvedRoot, dirname(input.articlePath), filename);
      const mimeType = mimeTypeForFormat(input.format);

      if (input.returnInline && exported.bytes.byteLength <= EXPORT_INLINE_BYTE_LIMIT) {
        if (input.format === "html") {
          return {
            status: "exported",
            format: input.format,
            appearance: input.appearance,
            filename,
            mimeType,
            bytesLength: exported.bytes.byteLength,
            buildHash: exported.buildHash,
            inlineText: Buffer.from(exported.bytes).toString("utf8"),
          };
        }
        return {
          status: "exported",
          format: input.format,
          appearance: input.appearance,
          filename,
          mimeType,
          bytesLength: exported.bytes.byteLength,
          buildHash: exported.buildHash,
          inlineBase64: Buffer.from(exported.bytes).toString("base64"),
        };
      }

      await writeFile(outputPath, exported.bytes);
      return {
        status: "exported",
        format: input.format,
        appearance: input.appearance,
        filename,
        outputPath,
        mimeType,
        bytesLength: exported.bytes.byteLength,
        buildHash: exported.buildHash,
      };
    } catch (error) {
      if (isMissingBrowserError(error)) {
        return {
          status: "missingBrowser",
          format: input.format,
          appearance: input.appearance,
          errorCode: error instanceof FaFaError ? error.code : "BROWSER_NOT_FOUND",
          errorMessage: error instanceof Error ? error.message : String(error),
        };
      }
      throw error;
    }
  }

  async inspectBrowser(): Promise<OrcaBrowserStatusSummary> {
    const settings = await this.readSettings();
    return toBrowserSummary(await this.inspectBrowserFn(settings.home, settings.browserPath || undefined));
  }

  async installBrowser(): Promise<OrcaInstallBrowserResult> {
    const settings = await this.readSettings();
    const installed = await this.installBrowserFn(settings.home);
    const summary = toBrowserSummary(installed);
    await this.notify("FaFa", `Export browser ready (${summary.source ?? "managed"})`);
    return { status: "installed", browser: summary };
  }

  async planDraft(input: {
    root: string;
    articlePath: string;
    accountId?: string;
  }): Promise<OrcaDraftPlanResult> {
    const resolvedRoot = resolve(input.root);
    const settings = await this.readSettings();
    const selectedAccounts = await this.readSelectedAccounts();
    const preferredAccountId = input.accountId ?? selectedAccounts[resolvedRoot];
    const [plan, userConfig] = await Promise.all([
      this.withService(resolvedRoot, (service) =>
        service.planDraftPush(input.articlePath, preferredAccountId),
      ),
      loadUserConfig(settings.home),
    ]);
    const accountName =
      userConfig.accounts.find((account) => account.id === plan.accountId)?.name ?? plan.accountId;

    return {
      root: resolvedRoot,
      articlePath: input.articlePath,
      articleId: plan.articleId,
      accountId: plan.accountId,
      accountName,
      buildHash: plan.buildHash,
      action: plan.action,
      uploads: plan.uploads,
      reusedUploads: plan.reusedUploads,
      diagnostics: plan.diagnostics.map((item) => ({
        code: item.code,
        severity: item.severity,
        message: item.message,
        ...(item.location?.line !== undefined ? { line: item.location.line } : {}),
      })),
    };
  }

  async pushDraft(input: {
    root: string;
    articlePath: string;
    accountId?: string;
    expectedBuildHash: string;
    confirmed: boolean;
  }): Promise<OrcaDraftPushResult> {
    const t = createOrcaTranslator();
    if (!input.confirmed || !input.expectedBuildHash.trim()) {
      throw new FaFaError("CHECK_FAILED", t("draft.confirmationRequired"));
    }

    const resolvedRoot = resolve(input.root);
    const selectedAccounts = await this.readSelectedAccounts();
    const targetAccountId = input.accountId ?? selectedAccounts[resolvedRoot];

    const receipt = await this.withService(resolvedRoot, async (service) => {
      const freshPlan = await service.planDraftPush(input.articlePath, targetAccountId);
      if (freshPlan.buildHash !== input.expectedBuildHash) {
        throw new FaFaError("STALE_BUILD", t("draft.staleBuild"));
      }
      return service.pushDraft(input.articlePath, freshPlan.accountId);
    });

    this.postStateChanged(
      { activeProjectRoot: resolvedRoot, selectedArticlePath: input.articlePath },
      "pushDraft",
    );
    await this.notify("FaFa", `WeChat draft ${receipt.action} (${receipt.mediaId})`);

    return {
      operationId: receipt.operationId,
      articleId: receipt.articleId,
      accountId: receipt.accountId,
      mediaId: receipt.mediaId,
      buildHash: receipt.buildHash,
      action: receipt.action,
      deliveredAt: receipt.deliveredAt,
    };
  }

  async selectAccount(root: string, accountId: string, localeInput?: string): Promise<OrcaWorkspaceState> {
    const resolvedRoot = resolve(root);
    const selectedAccounts = await this.readSelectedAccounts();
    selectedAccounts[resolvedRoot] = accountId;
    await this.orca.storage.set(STORAGE_SELECTED_ACCOUNTS, selectedAccounts);
    return this.refresh(localeInput, "selectAccount");
  }

  async upsertAccount(input: OrcaUpsertAccountInput & { locale?: string }): Promise<OrcaWorkspaceState> {
    const t = createOrcaTranslator(input.locale);
    const id = input.id.trim();
    const name = input.name.trim();
    const appId = input.appId.trim();
    const appSecret = input.appSecret?.trim();
    if (!id || !name || !appId) {
      throw new FaFaError("CONFIG_INVALID", t("error.accountFieldsRequired"));
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      throw new FaFaError("CONFIG_INVALID", t("error.accountIdInvalid"));
    }

    const settings = await this.readSettings();
    const existing = await loadUserConfig(settings.home);
    const exists = existing.accounts.some((account) => account.id === id);
    if (!exists && !appSecret) {
      throw new FaFaError("CONFIG_INVALID", t("error.accountSecretRequired"));
    }

    await upsertAccount(
      {
        id,
        name,
        appId,
        platform: "wechat",
        test: Boolean(input.test),
        ...(appSecret ? { appSecret } : {}),
      },
      settings.home,
    );

    const activeRoot = await this.readStoredActiveProject();
    if (activeRoot) {
      const selectedAccounts = await this.readSelectedAccounts();
      if (!selectedAccounts[activeRoot]) {
        selectedAccounts[activeRoot] = id;
        await this.orca.storage.set(STORAGE_SELECTED_ACCOUNTS, selectedAccounts);
      }
    }

    return this.refresh(input.locale, "upsertAccount");
  }

  async removeAccount(
    accountId: string,
    confirmed: boolean,
    localeInput?: string,
  ): Promise<OrcaWorkspaceState> {
    if (!confirmed) {
      throw new FaFaError("CHECK_FAILED", "Account deletion requires explicit confirmation");
    }
    const settings = await this.readSettings();
    await removeAccount(accountId, settings.home);
    const selectedAccounts = await this.readSelectedAccounts();
    let changed = false;
    for (const [root, selected] of Object.entries(selectedAccounts)) {
      if (selected === accountId) {
        delete selectedAccounts[root];
        changed = true;
      }
    }
    if (changed) {
      await this.orca.storage.set(STORAGE_SELECTED_ACCOUNTS, selectedAccounts);
    }
    return this.refresh(localeInput, "removeAccount");
  }

  async probeAccount(accountId: string): Promise<OrcaProbeAccountResult> {
    const settings = await this.readSettings();
    const [config, credential] = await Promise.all([
      loadUserConfig(settings.home),
      resolveWechatCredential(accountId, settings.home),
    ]);
    const account = config.accounts.find((item) => item.id === accountId);
    const probe = await this.createWechatClient(settings.home).probeDraftCapability(credential);
    return {
      accountId,
      name: account?.name ?? accountId,
      checkedAt: probe.checkedAt,
      ok: probe.ok,
    };
  }
}
