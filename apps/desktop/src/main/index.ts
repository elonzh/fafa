import { type FSWatcher, watch } from "node:fs";
import { join } from "node:path";
import { type BuildResult, FaFaService } from "@fafa/application";
import {
  getFaFaHome,
  loadUserConfig,
  removeAccount,
  resolveInsideProject,
  resolveWechatCredential,
  toPublicUserConfig,
  upsertAccount,
} from "@fafa/config";
import { FaFaError } from "@fafa/domain";
import { createTranslator, normalizeLocale } from "@fafa/i18n";
import { createDefaultWechatClient } from "@fafa/wechat-adapter";
import { app, BrowserWindow, dialog, type IpcMainInvokeEvent, ipcMain, shell } from "electron";
import type {
  ContentLibrarySnapshot,
  DesktopBuild,
  IpcResult,
  ProjectSnapshot,
  SaveAccountInput,
} from "../shared.js";
import { listContentDocuments, readContentDocument, saveContentDocument } from "./content-library.js";
import { DesktopStateStore } from "./desktop-state.js";
import { resolveDesktopThemeDirectory } from "./theme-directory.js";

let mainWindow: BrowserWindow | undefined;
let service: FaFaService | undefined;
let projectWatcher: FSWatcher | undefined;
const home = getFaFaHome();
const desktopState = new DesktopStateStore(join(app.getPath("userData"), "desktop-state.json"));
const mainMessages = {
  en: {
    "project.required": "Choose a FaFa project first",
    "ipc.untrusted": "Rejected IPC from an untrusted renderer",
    "account.saveFailed": "Could not save account {id}",
    "project.choose": "Open FaFa Library",
  },
  "zh-CN": {
    "project.required": "请先选择 FaFa 项目",
    "ipc.untrusted": "已拒绝来自不受信任渲染器的 IPC 请求",
    "account.saveFailed": "无法保存账号 {id}",
    "project.choose": "打开 FaFa 内容库",
  },
} as const;

function t() {
  return createTranslator(normalizeLocale(app.getLocale()), mainMessages);
}

process.env.FAFA_INTERNAL_THEMES_DIR = resolveDesktopThemeDirectory({
  appPath: app.getAppPath(),
  isPackaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
});

function requireService(): FaFaService {
  if (!service) throw new FaFaError("PROJECT_NOT_FOUND", t()("project.required"));
  return service;
}

function desktopBuild(build: BuildResult): DesktopBuild {
  return {
    articleId: build.artifact.articleId,
    title: build.metadata.title,
    sourcePath: build.parsed.manuscript.sourcePath,
    buildHash: build.artifact.buildHash,
    previewHtml: build.previewHtml,
    diagnostics: build.artifact.diagnostics,
  };
}

async function snapshot(current: FaFaService): Promise<ProjectSnapshot> {
  const [articles, config] = await Promise.all([current.listArticles(), loadUserConfig(home)]);
  const library = await contentLibrarySnapshot(
    current,
    articles.map((article) => article.path),
  );
  const publicConfig = toPublicUserConfig(config);
  return {
    ...library,
    articles,
    accounts: publicConfig.accounts,
    operations: current.state.listOperations(),
    ...(publicConfig.defaultAccount ? { defaultAccount: publicConfig.defaultAccount } : {}),
  };
}

async function contentLibrarySnapshot(
  current: FaFaService,
  publishablePaths?: readonly string[],
): Promise<ContentLibrarySnapshot> {
  const articlePaths = publishablePaths ?? (await current.listArticles()).map((article) => article.path);
  return {
    root: current.project.root,
    contentDir: current.project.config.contentDir,
    documents: await listContentDocuments(current.project, new Set(articlePaths)),
  };
}

async function inspectProject(path: string): Promise<ContentLibrarySnapshot> {
  const inspected = await FaFaService.open(path);
  try {
    return await contentLibrarySnapshot(inspected);
  } finally {
    inspected.close();
  }
}

function watchProject(current: FaFaService): void {
  projectWatcher?.close();
  const contentRoot = resolveInsideProject(current.project.root, current.project.config.contentDir);
  projectWatcher = watch(contentRoot, { recursive: true }, (_event, filename) => {
    const firstSegment = String(filename ?? "").split(/[\\/]/, 1)[0];
    if (firstSegment?.startsWith(".")) return;
    mainWindow?.webContents.send("project:changed");
  });
}

function errorResult(error: unknown): IpcResult<never> {
  return {
    ok: false,
    error: {
      code: error instanceof FaFaError ? error.code : "INTERNAL_ERROR",
      message: error instanceof Error ? error.message : String(error),
    },
  };
}

function assertTrustedSender(event: IpcMainInvokeEvent): void {
  const url = event.senderFrame?.url ?? "";
  const developmentUrl = process.env.ELECTRON_RENDERER_URL;
  if (url.startsWith("file:")) return;
  try {
    if (developmentUrl && new URL(url).origin === new URL(developmentUrl).origin) return;
  } catch {
    // Invalid renderer URLs are rejected below.
  }
  throw new FaFaError("CONFIG_INVALID", t()("ipc.untrusted"));
}

function safeExternalUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function handle<Args extends unknown[], Result>(
  channel: string,
  action: (...args: Args) => Promise<Result> | Result,
): void {
  ipcMain.handle(channel, async (event, ...args: Args): Promise<IpcResult<Result>> => {
    try {
      assertTrustedSender(event);
      return { ok: true, data: await action(...args) };
    } catch (error) {
      return errorResult(error);
    }
  });
}

function registerIpc(): void {
  handle("project:choose", async () => {
    const result = await dialog.showOpenDialog({
      title: t()("project.choose"),
      properties: ["openDirectory", "createDirectory"],
    });
    return result.canceled ? undefined : result.filePaths[0];
  });
  handle("project:open", async (path: string) => {
    const next = await FaFaService.open(path);
    service?.close();
    service = next;
    watchProject(next);
    const result = await snapshot(next);
    await desktopState.rememberProject(next.project.root);
    return result;
  });
  handle("project:inspect", (path: string) => inspectProject(path));
  handle("project:recent", () => desktopState.listRecentProjects());
  handle("project:forget", (path: string) => desktopState.forgetProject(path));
  handle("project:refresh", () => snapshot(requireService()));
  handle("project:build", async (article: string) => desktopBuild(await requireService().build(article)));
  handle("draft:plan", (article: string, account?: string) =>
    requireService().planDraftPush(article, account || undefined),
  );
  handle("draft:push", (article: string, account?: string) =>
    requireService().pushDraft(article, account || undefined),
  );
  handle("operations:list", () => requireService().state.listOperations());
  handle("source:read", (path: string) => readContentDocument(requireService().project, path));
  handle("source:save", (path: string, markdown: string, expectedRevision: string) =>
    saveContentDocument(requireService().project, path, markdown, expectedRevision),
  );
  handle("source:open", async (path: string) => {
    const current = requireService();
    const source = await readContentDocument(current.project, path);
    const error = await shell.openPath(join(current.project.root, source.path));
    if (error) throw new FaFaError("ARTICLE_NOT_FOUND", error);
  });
  handle("accounts:list", async () => {
    const config = await loadUserConfig(home);
    return toPublicUserConfig(config);
  });
  handle("accounts:save", async (input: SaveAccountInput) => {
    const config = await upsertAccount(
      {
        id: input.id,
        platform: "wechat",
        name: input.name,
        appId: input.appId,
        ...(input.appSecret ? { appSecret: input.appSecret } : {}),
        test: input.test,
      },
      home,
    );
    const account = toPublicUserConfig(config).accounts.find((candidate) => candidate.id === input.id);
    if (!account) {
      throw new FaFaError("CONFIG_INVALID", t()("account.saveFailed", { id: input.id }));
    }
    return account;
  });
  handle("accounts:remove", async (id: string) => {
    await removeAccount(id, home);
  });
  handle("accounts:probe", async (id: string) => {
    const credential = await resolveWechatCredential(id, home);
    return createDefaultWechatClient(home).probeDraftCapability(credential);
  });
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    title: "FaFa",
    width: 1440,
    height: 920,
    minWidth: 1040,
    minHeight: 680,
    backgroundColor: "#ffffff",
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 14, y: 16 },
    webPreferences: {
      preload: join(__dirname, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const external = safeExternalUrl(url);
    if (external) void shell.openExternal(external);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-attach-webview", (event) => event.preventDefault());
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (url !== mainWindow?.webContents.getURL()) {
      event.preventDefault();
      const external = safeExternalUrl(url);
      if (external) void shell.openExternal(external);
    }
  });
  mainWindow.webContents.session.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });

  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void mainWindow.loadFile(join(__dirname, "../renderer/index.html"));
  }
}

app.whenReady().then(() => {
  registerIpc();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  projectWatcher?.close();
  service?.close();
});
