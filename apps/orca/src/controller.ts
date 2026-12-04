import { randomUUID } from "node:crypto";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { FaFaError } from "@fafa/domain";
import type { OrcaWorkerApi } from "orca/worker";
import {
  type ApplicationBackendOverrides,
  ApplicationFaFaBackend,
  type BackendPreviewResult,
  CliFaFaBackend,
  type FaFaBackend,
  type OrcaWechatClient,
  tryLoadApplicationModules,
} from "./backend.ts";
import { chunkText, PREVIEW_INLINE_BYTE_LIMIT } from "./model.ts";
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

export type { OrcaWechatClient };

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

export interface FaFaOrcaDependencies extends ApplicationBackendOverrides {
  backend?: FaFaBackend;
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

function defaultHomeFallback(): string {
  const fromEnv = process.env.FAFA_HOME?.trim();
  return fromEnv ? resolve(fromEnv) : join(homedir(), ".fafa");
}

function resolveInsideRoot(root: string, candidate: string): string {
  const resolvedRoot = resolve(root);
  const full = resolve(resolvedRoot, candidate);
  const rel = relative(resolvedRoot, full);
  if (rel.startsWith("..") || isAbsolute(rel) || rel.startsWith(`..${sep}`)) {
    throw new FaFaError("CONFIG_INVALID", `Path escapes project root: ${candidate}`);
  }
  return full;
}

function errorMessage(error: unknown): string {
  if (error instanceof FaFaError) return `${error.code}: ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}

export class FaFaOrcaController {
  private readonly previewChunks = new Map<string, string[]>();
  private cachedCliPath: string | null = null;
  private cachedCliBackend: CliFaFaBackend | null = null;
  private cachedAppBackend: ApplicationFaFaBackend | null = null;

  constructor(
    private readonly orca: OrcaWorkerApi,
    private readonly dependencies: FaFaOrcaDependencies = {},
  ) {}

  private async readSettings(): Promise<OrcaPluginSettingsSummary> {
    const raw = await this.orca.settings.get();
    const cliPath = typeof raw.cliPath === "string" ? raw.cliPath.trim() : "";
    const homeRaw = typeof raw.home === "string" ? raw.home.trim() : "";
    const browserPath = typeof raw.browserPath === "string" ? raw.browserPath.trim() : "";
    const limitRaw = typeof raw.operationLimit === "number" ? raw.operationLimit : 50;
    const operationLimit = Math.min(500, Math.max(1, Math.trunc(limitRaw)));
    const autoRefreshPreview = typeof raw.autoRefreshPreview === "boolean" ? raw.autoRefreshPreview : true;
    return {
      cliPath,
      home: homeRaw ? resolve(homeRaw) : defaultHomeFallback(),
      browserPath,
      operationLimit,
      autoRefreshPreview,
    };
  }

  private async resolveBackend(settings: OrcaPluginSettingsSummary): Promise<FaFaBackend> {
    if (this.dependencies.backend) return this.dependencies.backend;

    if (settings.cliPath) {
      if (!this.cachedCliBackend || this.cachedCliPath !== settings.cliPath) {
        this.cachedCliPath = settings.cliPath;
        this.cachedCliBackend = new CliFaFaBackend(settings.cliPath);
      }
      return this.cachedCliBackend;
    }

    if (!this.cachedAppBackend) {
      const modules = await tryLoadApplicationModules();
      if (modules) {
        this.cachedAppBackend = new ApplicationFaFaBackend(modules, this.dependencies);
      }
    }
    if (this.cachedAppBackend) return this.cachedAppBackend;

    if (!this.cachedCliBackend || this.cachedCliPath !== "") {
      this.cachedCliPath = "";
      this.cachedCliBackend = new CliFaFaBackend("");
    }
    return this.cachedCliBackend;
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

  private async discoverProjects(
    backend: FaFaBackend,
    home: string,
  ): Promise<{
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
        const snapshot = await backend.readProject(workspace.path, home);
        projects.push({
          root: workspace.path,
          workspaceId: workspace.id,
          name: workspace.name,
          ...snapshot,
        });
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
    const backend = await this.resolveBackend(settings);
    const [
      { focusedWorkspace, projects },
      storedRoot,
      selectedArticles,
      selectedAccounts,
      accounts,
      presets,
    ] = await Promise.all([
      this.discoverProjects(backend, settings.home),
      this.readStoredActiveProject(),
      this.readSelectedArticles(),
      this.readSelectedAccounts(),
      backend.listAccounts(settings.home).catch(() => ({ defaultAccount: null, items: [] })),
      backend.listPresets(locale, settings.home).catch(() => ({
        themes: [{ id: "default", name: "Default" }],
        codeThemes: [{ id: "github-light", name: "GitHub Light" }],
        imageCaptions: [{ id: "none", name: "None" }],
      })),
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

    const projectAccount = activeProjectRoot ? selectedAccounts[activeProjectRoot] : undefined;
    const validProjectAccount =
      projectAccount && accounts.items.some((account) => account.id === projectAccount)
        ? projectAccount
        : undefined;
    const selectedAccountId = validProjectAccount ?? accounts.defaultAccount ?? accounts.items[0]?.id ?? null;

    let operations: OrcaWorkspaceState["operations"] = [];
    if (activeProjectRoot) {
      try {
        operations = await backend.listOperations(activeProjectRoot, settings.home, settings.operationLimit);
      } catch (error) {
        this.orca.log(`Failed to read operations for ${activeProjectRoot}: ${errorMessage(error)}`);
      }
    }

    let browser: OrcaBrowserStatusSummary | null = null;
    try {
      browser = await backend.inspectBrowser(settings.home, settings.browserPath || undefined);
    } catch {
      browser = null;
    }

    const state: OrcaWorkspaceState = {
      focusedWorkspace,
      projects,
      activeProjectRoot,
      selectedArticlePath,
      accounts,
      selectedAccountId,
      operations,
      presets,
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
    const settings = await this.readSettings();
    const backend = await this.resolveBackend(settings);
    let targetRoot = rootInput ? resolve(rootInput) : null;
    if (!targetRoot) {
      const { focusedWorkspace } = await this.discoverProjects(backend, settings.home);
      targetRoot = focusedWorkspace?.path ?? null;
    }
    if (!targetRoot) {
      throw new FaFaError("PROJECT_NOT_FOUND", t("error.noWorkspace"));
    }
    await backend.initProject(targetRoot);
    await this.orca.storage.set(STORAGE_ACTIVE_PROJECT, targetRoot);
    const state = await this.refresh(localeInput, "initLibrary");
    await this.notify(t("app.title"), `已初始化内容库 fafa.config.yaml：${basename(targetRoot)}`);
    return state;
  }

  private async resolveWorkspaceIdForRoot(root: string): Promise<string | null> {
    const { workspaces } = await this.listLocalWorkspaces();
    const resolved = resolve(root);
    return workspaces.find((item) => item.path === resolved)?.id ?? null;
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
    const fullPath = resolveInsideRoot(resolvedRoot, articlePath);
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
    const settings = await this.readSettings();
    const backend = await this.resolveBackend(settings);
    await backend.setProjectDefaults({
      root: resolve(input.root),
      home: settings.home,
      ...(input.theme !== undefined ? { theme: input.theme } : {}),
      ...(input.codeTheme !== undefined ? { codeTheme: input.codeTheme } : {}),
      ...(input.imageCaption !== undefined ? { imageCaption: input.imageCaption } : {}),
      locale,
    });
    return this.refresh(locale, "projectDefaults");
  }

  private packPreviewResult(result: BackendPreviewResult): OrcaPreviewBuildResult {
    const { previewHtml, ...base } = result;
    if (Buffer.byteLength(previewHtml, "utf8") <= PREVIEW_INLINE_BYTE_LIMIT) {
      return { ...base, inlineHtml: previewHtml };
    }

    const chunks = chunkText(previewHtml);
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

  async setArticleOption(input: {
    root: string;
    articlePath: string;
    field: "theme" | "codeTheme" | "imageCaption";
    value: string;
    locale?: string;
  }): Promise<OrcaPreviewBuildResult> {
    const locale = resolveOrcaLocale(input.locale);
    const resolvedRoot = resolve(input.root);
    const settings = await this.readSettings();
    const backend = await this.resolveBackend(settings);
    const built = await backend.setArticleOption({
      root: resolvedRoot,
      home: settings.home,
      articlePath: input.articlePath,
      field: input.field,
      value: input.value,
      locale,
    });
    const preview = this.packPreviewResult(built);
    this.postStateChanged(
      { activeProjectRoot: resolvedRoot, selectedArticlePath: input.articlePath },
      `article.${input.field}`,
    );
    this.orca.panels.post("fafa.previewRequested", { root: resolvedRoot, articlePath: input.articlePath });
    return preview;
  }

  async checkArticle(root: string, articlePath: string): Promise<OrcaCheckArticleResult> {
    const settings = await this.readSettings();
    const backend = await this.resolveBackend(settings);
    return backend.checkArticle(resolve(root), settings.home, articlePath);
  }

  async buildPreview(
    rootInput?: string,
    articlePathInput?: string,
    localeInput?: string,
  ): Promise<OrcaPreviewBuildResult> {
    const locale = resolveOrcaLocale(localeInput);
    let root = rootInput ? resolve(rootInput) : null;
    let articlePath = articlePathInput ?? null;

    if (!root || !articlePath) {
      const state = await this.getState(locale);
      root = root ?? state.activeProjectRoot;
      articlePath = articlePath ?? state.selectedArticlePath;
    }
    if (!root) {
      throw new FaFaError("PROJECT_NOT_FOUND", createOrcaTranslator(locale)("error.noProject"));
    }
    if (!articlePath) {
      throw new FaFaError("ARTICLE_NOT_FOUND", createOrcaTranslator(locale)("error.noArticle"));
    }

    const settings = await this.readSettings();
    const backend = await this.resolveBackend(settings);
    const built = await backend.buildPreview(root, settings.home, articlePath, locale);
    return this.packPreviewResult(built);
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
    const settings = await this.readSettings();
    const backend = await this.resolveBackend(settings);
    return backend.exportArticle({
      root: resolve(input.root),
      home: settings.home,
      articlePath: input.articlePath,
      format: input.format,
      appearance: input.appearance,
      ...(settings.browserPath ? { browserPath: settings.browserPath } : {}),
      ...(input.returnInline !== undefined ? { returnInline: input.returnInline } : {}),
    });
  }

  async inspectBrowser(): Promise<OrcaBrowserStatusSummary> {
    const settings = await this.readSettings();
    const backend = await this.resolveBackend(settings);
    return backend.inspectBrowser(settings.home, settings.browserPath || undefined);
  }

  async installBrowser(): Promise<OrcaInstallBrowserResult> {
    const settings = await this.readSettings();
    const backend = await this.resolveBackend(settings);
    const summary = await backend.installBrowser(settings.home);
    await this.notify(
      createOrcaTranslator()("app.title"),
      createOrcaTranslator()("export.browserInstalled", { source: summary.source ?? "managed" }),
    );
    return { status: "installed", browser: summary };
  }

  async planDraft(input: {
    root: string;
    articlePath: string;
    accountId?: string;
  }): Promise<OrcaDraftPlanResult> {
    const resolvedRoot = resolve(input.root);
    const settings = await this.readSettings();
    const backend = await this.resolveBackend(settings);
    const selectedAccounts = await this.readSelectedAccounts();
    const preferredAccountId = input.accountId ?? selectedAccounts[resolvedRoot];
    return backend.planDraft({
      root: resolvedRoot,
      home: settings.home,
      articlePath: input.articlePath,
      ...(preferredAccountId ? { accountId: preferredAccountId } : {}),
    });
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
    const settings = await this.readSettings();
    const backend = await this.resolveBackend(settings);
    const selectedAccounts = await this.readSelectedAccounts();
    const targetAccountId = input.accountId ?? selectedAccounts[resolvedRoot];

    const receipt = await backend.pushDraft({
      root: resolvedRoot,
      home: settings.home,
      articlePath: input.articlePath,
      ...(targetAccountId ? { accountId: targetAccountId } : {}),
      expectedBuildHash: input.expectedBuildHash,
    });

    this.postStateChanged(
      { activeProjectRoot: resolvedRoot, selectedArticlePath: input.articlePath },
      "pushDraft",
    );
    await this.notify(
      t("app.title"),
      t("draft.pushSucceeded", {
        action: receipt.action === "created" ? t("draft.actionCreated") : t("draft.actionUpdated"),
        mediaId: receipt.mediaId,
      }),
    );
    return receipt;
  }

  async selectAccount(root: string, accountId: string, localeInput?: string): Promise<OrcaWorkspaceState> {
    const resolvedRoot = resolve(root);
    const selectedAccounts = await this.readSelectedAccounts();
    selectedAccounts[resolvedRoot] = accountId;
    await this.orca.storage.set(STORAGE_SELECTED_ACCOUNTS, selectedAccounts);
    return this.refresh(localeInput, "selectAccount");
  }

  async upsertAccount(input: OrcaUpsertAccountInput & { locale?: string }): Promise<OrcaWorkspaceState> {
    const locale = resolveOrcaLocale(input.locale);
    const t = createOrcaTranslator(locale);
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
    const backend = await this.resolveBackend(settings);
    const existing = await backend.listAccounts(settings.home);
    const exists = existing.items.some((account) => account.id === id);
    if (!exists && !appSecret) {
      throw new FaFaError("CONFIG_INVALID", t("error.accountSecretRequired"));
    }

    await backend.upsertAccount({
      home: settings.home,
      id,
      name,
      appId,
      ...(appSecret ? { appSecret } : {}),
      test: Boolean(input.test),
      locale,
    });

    const activeRoot = await this.readStoredActiveProject();
    if (activeRoot) {
      const selectedAccounts = await this.readSelectedAccounts();
      if (!selectedAccounts[activeRoot]) {
        selectedAccounts[activeRoot] = id;
        await this.orca.storage.set(STORAGE_SELECTED_ACCOUNTS, selectedAccounts);
      }
    }

    return this.refresh(locale, "upsertAccount");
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
    const backend = await this.resolveBackend(settings);
    await backend.removeAccount(settings.home, accountId);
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
    const backend = await this.resolveBackend(settings);
    return backend.probeAccount(settings.home, accountId);
  }
}
