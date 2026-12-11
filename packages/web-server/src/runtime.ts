import { type FSWatcher, watch } from "node:fs";
import { access, lstat, mkdir, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join, relative, resolve } from "node:path";
import {
  type BuildResult,
  FaFaService,
  type FaFaServiceOptions,
  inspectExportBrowser,
  installExportBrowser,
} from "@fafa/application";
import {
  type ArticleStyleField,
  CONFIG_FILENAME,
  type ContentDiscoveryFilter,
  type LibraryRegistryEntry,
  type LibraryStatusSummary,
  type ProjectDefaultsPatch,
  assertCanonicalInsideProject,
  createContentDiscoveryFilter,
  loadProjectAtRoot,
  loadUserConfig,
  resolveArticleSource,
  resolveInsideProject,
  updateArticleFrontmatterFile,
  updateProjectDefaults,
} from "@fafa/config";
import { FaFaError, hasErrors } from "@fafa/domain";
import {
  type BrowserRuntimeStatus,
  type ExportAppearance,
  type ExportFormat,
  exportFilename,
} from "@fafa/exporter";
import type { SupportedLocale } from "@fafa/i18n";
import {
  listWechatThemePresets,
  resolveCodeHighlightTheme,
  resolveImageCaptionMode,
  resolveWechatTheme,
} from "@fafa/renderer-wechat";
import { createDefaultWechatClient } from "@fafa/wechat-adapter";
import type { WechatDraftClient } from "@fafa/wechat-client";
import { PREVIEW_CACHE_LIMIT, WATCH_DEBOUNCE_MS } from "./constants.js";
import type {
  LibraryWatchEvent,
  WebArticleSummary,
  WebCheckPayload,
  WebDiagnosticSummary,
  WebDraftPlanPayload,
  WebDraftPushPayload,
  WebExportPayload,
  WebLibrarySnapshot,
  WebOperationSummary,
  WebPreviewPayload,
} from "./types.js";

export interface WebServerDependencies {
  openService?: (root: string, options: FaFaServiceOptions) => Promise<FaFaService>;
  createWechatClient?: (home: string) => WechatDraftClient;
  inspectBrowser?: (home: string, browserPath?: string) => Promise<BrowserRuntimeStatus>;
  installBrowser?: (home: string) => Promise<BrowserRuntimeStatus>;
}

interface CachedPreviewEntry {
  signature: string;
  locale: SupportedLocale;
  payload: WebPreviewPayload;
}

function normalizeDiagnostics(diagnostics: BuildResult["artifact"]["diagnostics"]): WebDiagnosticSummary[] {
  return diagnostics.map((item) => ({
    code: item.code,
    severity: item.severity,
    message: item.message,
    ...(item.location?.line !== undefined ? { line: item.location.line } : {}),
  }));
}

function mimeTypeForFormat(format: ExportFormat): string {
  if (format === "html") return "text/html; charset=utf-8";
  if (format === "pdf") return "application/pdf";
  return "image/png";
}

async function fileSignature(path: string): Promise<string> {
  try {
    const info = await stat(path);
    return `${info.mtimeMs}:${info.size}`;
  } catch {
    return "missing";
  }
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function collectDirectoriesForFallbackWatch(
  root: string,
  baseDir: string,
  filter: ContentDiscoveryFilter,
  out: string[],
): Promise<void> {
  out.push(baseDir);
  const entries = await readdir(baseDir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const child = join(baseDir, entry.name);
    if (filter.ignores(relative(root, child), true)) continue;
    await collectDirectoriesForFallbackWatch(root, child, filter, out);
  }
}

export class LibraryRuntime {
  private service: FaFaService | null = null;
  private openingPromise: Promise<FaFaService> | null = null;
  private serviceGeneration = 0;
  private cacheGeneration = 0;
  private articlesCache: WebArticleSummary[] | null = null;
  private readonly previewCache = new Map<string, CachedPreviewEntry>();
  private readonly listeners = new Set<(event: LibraryWatchEvent) => void>();
  private watchers: FSWatcher[] = [];
  private watchFilter: ContentDiscoveryFilter | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingChangedPaths = new Set<string>();
  private pendingConfigChanged = false;
  private watching = false;
  private watchStartPromise: Promise<void> | null = null;
  private watchGeneration = 0;
  private usesFallbackWatch = false;

  constructor(
    public entry: LibraryRegistryEntry,
    private readonly home: string,
    private readonly dependencies: WebServerDependencies = {},
  ) {}

  private createWechat(): WechatDraftClient {
    return this.dependencies.createWechatClient
      ? this.dependencies.createWechatClient(this.home)
      : createDefaultWechatClient(this.home);
  }

  private async ensureService(): Promise<FaFaService> {
    if (this.service) return this.service;
    if (!this.openingPromise) {
      const generation = this.serviceGeneration;
      const openTask = (async () => {
        const options: FaFaServiceOptions = {
          home: this.home,
          exactRoot: true,
          wechat: this.createWechat(),
        };
        const opened = this.dependencies.openService
          ? await this.dependencies.openService(this.entry.root, options)
          : await FaFaService.open(this.entry.root, options);
        if (generation !== this.serviceGeneration) {
          opened.close();
          return this.ensureService();
        }
        this.service = opened;
        return opened;
      })().finally(() => {
        if (this.openingPromise === openTask) {
          this.openingPromise = null;
        }
      });
      this.openingPromise = openTask;
    }
    return this.openingPromise;
  }

  invalidateAllCaches(): void {
    this.cacheGeneration += 1;
    this.articlesCache = null;
    this.previewCache.clear();
  }

  invalidateService(): void {
    this.serviceGeneration += 1;
    this.openingPromise = null;
    this.invalidateAllCaches();
    if (this.service) {
      this.service.close();
      this.service = null;
    }
  }

  subscribe(listener: (event: LibraryWatchEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.stopWatching();
      }
    };
  }

  emit(event: LibraryWatchEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  async ensureWatching(): Promise<void> {
    if (this.watching && this.watchers.length > 0) return;
    if (this.watchStartPromise) return this.watchStartPromise;

    const generation = ++this.watchGeneration;
    const startTask = (async () => {
      const createdWatchers: FSWatcher[] = [];
      try {
        const service = await this.ensureService();
        if (generation !== this.watchGeneration || this.listeners.size === 0) return;

        const filter = await createContentDiscoveryFilter(this.entry.root);
        if (generation !== this.watchGeneration || this.listeners.size === 0) return;

        const rootsToWatch = new Set<string>([this.entry.root, ...service.project.contentRoots]);
        const supportsRecursive = process.platform === "darwin" || process.platform === "win32";
        let usedFallback = false;

        const onWatcherError = () => {
          if (generation !== this.watchGeneration) return;
          this.invalidateAllCaches();
          this.stopWatching();
          if (this.listeners.size > 0) {
            void this.ensureWatching();
          }
        };

        for (const watchRoot of rootsToWatch) {
          if (supportsRecursive) {
            try {
              const watcher = watch(watchRoot, { recursive: true }, (_eventType, filename) => {
                this.handleRawWatchEvent(watchRoot, filename);
              });
              watcher.on("error", onWatcherError);
              createdWatchers.push(watcher);
              continue;
            } catch {
              // Fall through to non-recursive watch when recursive watch is unavailable.
            }
          }
          usedFallback = true;
          const dirs: string[] = [];
          await collectDirectoriesForFallbackWatch(this.entry.root, watchRoot, filter, dirs);
          if (generation !== this.watchGeneration || this.listeners.size === 0) {
            for (const watcher of createdWatchers) watcher.close();
            return;
          }
          for (const dir of dirs) {
            try {
              const watcher = watch(dir, (_eventType, filename) => {
                this.handleRawWatchEvent(dir, filename);
              });
              watcher.on("error", onWatcherError);
              createdWatchers.push(watcher);
            } catch {
              // Ignore unreadable directories.
            }
          }
        }

        if (generation !== this.watchGeneration || this.listeners.size === 0) {
          for (const watcher of createdWatchers) watcher.close();
          return;
        }
        this.watchFilter = filter;
        this.watchers = createdWatchers;
        this.usesFallbackWatch = usedFallback;
        this.watching = true;
      } catch {
        for (const watcher of createdWatchers) watcher.close();
        if (generation === this.watchGeneration) {
          this.watching = false;
        }
      }
    })().finally(() => {
      if (this.watchStartPromise === startTask) {
        this.watchStartPromise = null;
      }
    });

    this.watchStartPromise = startTask;
    return startTask;
  }

  private handleRawWatchEvent(baseDir: string, filename: string | Buffer | null): void {
    const rawName = typeof filename === "string" ? filename : filename?.toString("utf8");
    if (!rawName) {
      // Conservative fallback when the OS omits the changed filename.
      this.pendingChangedPaths.add("*");
      this.scheduleWatchFlush();
      return;
    }
    const fullPath = resolve(baseDir, rawName);
    const relPath = relative(this.entry.root, fullPath).replaceAll("\\", "/");
    if (!relPath || relPath.startsWith("..")) return;

    if (relPath === CONFIG_FILENAME || relPath === ".gitignore") {
      this.pendingConfigChanged = true;
      this.scheduleWatchFlush();
      return;
    }

    if (this.watchFilter?.ignores(relPath, false)) {
      return;
    }
    const segments = relPath.split("/");
    if (segments.some((segment) => segment.startsWith("."))) {
      return;
    }

    this.pendingChangedPaths.add(relPath);
    this.scheduleWatchFlush();
  }

  private scheduleWatchFlush(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.flushWatchEvents();
    }, WATCH_DEBOUNCE_MS);
  }

  private flushWatchEvents(): void {
    const timestamp = new Date().toISOString();
    const configChanged = this.pendingConfigChanged;
    const paths = [...this.pendingChangedPaths];
    this.pendingConfigChanged = false;
    this.pendingChangedPaths.clear();

    if (configChanged) {
      this.invalidateService();
      this.stopWatching();
      if (this.listeners.size > 0) {
        void this.ensureWatching();
      }
      this.emit({
        type: "config.changed",
        libraryId: this.entry.id,
        timestamp,
      });
      return;
    }

    if (paths.length === 0) return;

    const hasWildcard = paths.includes("*");
    const hasMarkdown = hasWildcard || paths.some((item) => extname(item).toLowerCase() === ".md");
    const hasNonMarkdown = hasWildcard || paths.some((item) => extname(item).toLowerCase() !== ".md");

    // On non-recursive watch platforms (Linux), re-scan directories whenever a directory may have been added or renamed.
    if (this.usesFallbackWatch && hasNonMarkdown && this.listeners.size > 0) {
      this.stopWatching();
      void this.ensureWatching();
    }

    // Any markdown file in the library may be embedded by another article via Obsidian embeds,
    // and any asset/CSS/directory change may affect previews or discovery.
    this.cacheGeneration += 1;
    this.articlesCache = null;
    this.previewCache.clear();
    const invalidateAll = true;

    if (hasMarkdown || hasNonMarkdown) {
      this.emit({
        type: "articles.changed",
        libraryId: this.entry.id,
        paths,
        timestamp,
      });
    }
    this.emit({
      type: "article.updated",
      libraryId: this.entry.id,
      paths,
      invalidateAll,
      timestamp,
    });
  }

  stopWatching(): void {
    this.watchGeneration += 1;
    this.watching = false;
    this.watchStartPromise = null;
    this.usesFallbackWatch = false;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    for (const watcher of this.watchers) {
      watcher.close();
    }
    this.watchers = [];
    this.pendingChangedPaths.clear();
    this.pendingConfigChanged = false;
    // Drop cached previews/snapshots when going idle so reopening always reflects offline edits.
    this.invalidateAllCaches();
  }

  close(): void {
    this.stopWatching();
    this.listeners.clear();
    this.invalidateService();
  }

  async getSnapshot(): Promise<WebLibrarySnapshot> {
    const service = await this.ensureService();
    if (!this.articlesCache) {
      this.articlesCache = await service.listArticles();
    }
    const librarySummary: LibraryStatusSummary = {
      ...this.entry,
      exists: true,
      hasConfig: await pathExists(join(this.entry.root, CONFIG_FILENAME)),
    };
    return {
      library: librarySummary,
      project: {
        contentDirs: service.project.config.contentDirs,
        theme: service.project.config.defaults.theme,
        codeTheme: service.project.config.defaults.codeTheme,
        imageCaption: service.project.config.defaults.imageCaption,
        ...(service.project.config.defaults.author ? { author: service.project.config.defaults.author } : {}),
      },
      articles: this.articlesCache,
    };
  }

  private async computePreviewSignature(articlePath: string, locale: SupportedLocale): Promise<string> {
    const fullArticlePath = resolveInsideProject(this.entry.root, articlePath);
    const [articleSig, configSig] = await Promise.all([
      fileSignature(fullArticlePath),
      fileSignature(join(this.entry.root, CONFIG_FILENAME)),
    ]);
    return `${locale}|${articleSig}|${configSig}`;
  }

  async buildPreview(
    articlePath: string,
    locale: SupportedLocale,
    options: { bypassCache?: boolean } = {},
  ): Promise<WebPreviewPayload> {
    const startGeneration = this.cacheGeneration;
    const signature = await this.computePreviewSignature(articlePath, locale);
    if (!options.bypassCache) {
      const cached = this.previewCache.get(articlePath);
      if (cached && cached.signature === signature && cached.locale === locale) {
        return { ...cached.payload, cached: true };
      }
    }

    const service = await this.ensureService();
    const build = await service.build(articlePath);
    const presetName = listWechatThemePresets(locale).find(
      (preset) => preset.id === build.theme.reference,
    )?.name;
    const rawFrontmatter = build.parsed.manuscript.frontmatter;
    const overrides: WebPreviewPayload["overrides"] = {
      ...(typeof rawFrontmatter.theme === "string" && rawFrontmatter.theme.trim()
        ? { theme: rawFrontmatter.theme.trim() }
        : {}),
      ...(typeof rawFrontmatter.codeTheme === "string" && rawFrontmatter.codeTheme.trim()
        ? { codeTheme: rawFrontmatter.codeTheme.trim() }
        : {}),
      ...(typeof rawFrontmatter.imageCaption === "string" && rawFrontmatter.imageCaption.trim()
        ? { imageCaption: rawFrontmatter.imageCaption.trim() }
        : {}),
    };

    const payload: WebPreviewPayload = {
      libraryId: this.entry.id,
      articlePath,
      articleId: build.parsed.manuscript.id,
      title: build.metadata.title,
      ...(build.metadata.author ? { author: build.metadata.author } : {}),
      ...(build.metadata.summary ? { summary: build.metadata.summary } : {}),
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
      imageCaption: build.metadata.imageCaption ?? service.project.config.defaults.imageCaption,
      overrides,
      diagnostics: normalizeDiagnostics(build.artifact.diagnostics),
      previewHtml: build.previewHtml,
      wechatHtml: build.artifact.html,
      renderedAt: new Date().toISOString(),
      cached: false,
    };

    if (startGeneration === this.cacheGeneration) {
      this.previewCache.delete(articlePath);
      this.previewCache.set(articlePath, { signature, locale, payload });
      while (this.previewCache.size > PREVIEW_CACHE_LIMIT) {
        const oldestKey = this.previewCache.keys().next().value;
        if (oldestKey) this.previewCache.delete(oldestKey);
      }
    }
    return payload;
  }

  async checkArticle(articlePath: string): Promise<WebCheckPayload> {
    const service = await this.ensureService();
    const build = await service.build(articlePath);
    const diagnostics = normalizeDiagnostics(build.artifact.diagnostics);
    return {
      libraryId: this.entry.id,
      articlePath,
      articleId: build.parsed.manuscript.id,
      title: build.metadata.title,
      buildHash: build.artifact.buildHash,
      ok: !hasErrors(build.artifact.diagnostics),
      errorCount: diagnostics.filter((item) => item.severity === "error").length,
      warningCount: diagnostics.filter((item) => item.severity === "warning").length,
      diagnostics,
    };
  }

  async setProjectDefaults(input: {
    theme?: string;
    codeTheme?: string;
    imageCaption?: string;
    locale: SupportedLocale;
  }): Promise<WebLibrarySnapshot> {
    const patch: ProjectDefaultsPatch = {};
    if (input.theme !== undefined) {
      const resolved = await resolveWechatTheme(this.entry.root, input.theme, input.locale);
      patch.theme = resolved.reference;
    }
    if (input.codeTheme !== undefined) {
      const resolved = resolveCodeHighlightTheme(input.codeTheme, input.locale);
      patch.codeTheme = resolved.id;
    }
    if (input.imageCaption !== undefined) {
      patch.imageCaption = resolveImageCaptionMode(input.imageCaption);
    }
    if (Object.keys(patch).length > 0) {
      await updateProjectDefaults(this.entry.root, patch, { exactRoot: true });
    }
    this.invalidateService();
    this.emit({
      type: "config.changed",
      libraryId: this.entry.id,
      timestamp: new Date().toISOString(),
    });
    return this.getSnapshot();
  }

  async setArticleOption(input: {
    articlePath: string;
    field: ArticleStyleField;
    value: string | null;
    locale: SupportedLocale;
  }): Promise<WebPreviewPayload> {
    const project = await loadProjectAtRoot(this.entry.root);
    const source = await resolveArticleSource(project, input.articlePath);
    let normalizedValue: string | null = null;
    if (input.value !== null) {
      if (input.field === "theme") {
        normalizedValue = (await resolveWechatTheme(project.root, input.value, input.locale)).reference;
      } else if (input.field === "codeTheme") {
        normalizedValue = resolveCodeHighlightTheme(input.value, input.locale).id;
      } else {
        normalizedValue = resolveImageCaptionMode(input.value);
      }
    }

    await updateArticleFrontmatterFile(project.root, source.inputPath, input.field, normalizedValue);
    this.previewCache.delete(input.articlePath);
    const preview = await this.buildPreview(input.articlePath, input.locale, { bypassCache: true });
    this.emit({
      type: "article.updated",
      libraryId: this.entry.id,
      paths: [input.articlePath],
      invalidateAll: false,
      timestamp: new Date().toISOString(),
    });
    return preview;
  }

  async exportArticle(input: {
    articlePath: string;
    format: ExportFormat;
    appearance: ExportAppearance;
    browserPath?: string;
    saveToDisk?: boolean;
  }): Promise<WebExportPayload> {
    const service = await this.ensureService();
    try {
      const exported = await service.exportArticle(input.articlePath, {
        format: input.format,
        appearance: input.appearance,
        ...(input.browserPath ? { browserPath: input.browserPath } : {}),
      });
      const filename = exportFilename(exported.articleId, input.format, input.appearance);
      const mimeType = mimeTypeForFormat(input.format);
      let outputPath: string | undefined;
      if (input.saveToDisk) {
        const canonicalArticle = await assertCanonicalInsideProject(this.entry.root, input.articlePath);
        const targetDir = await assertCanonicalInsideProject(this.entry.root, dirname(canonicalArticle));
        outputPath = join(targetDir, filename);
        try {
          const existingStat = await lstat(outputPath);
          if (existingStat.isSymbolicLink()) {
            throw new FaFaError(
              "CONFIG_INVALID",
              `Refusing to overwrite symlink export target: ${outputPath}`,
            );
          }
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        }
        await mkdir(targetDir, { recursive: true });
        await writeFile(outputPath, exported.bytes);
      }
      return {
        status: "exported",
        format: input.format,
        appearance: input.appearance,
        filename,
        ...(outputPath ? { outputPath } : {}),
        mimeType,
        bytesLength: exported.bytes.byteLength,
        buildHash: exported.buildHash,
        contentBase64: Buffer.from(exported.bytes).toString("base64"),
      };
    } catch (error) {
      if (error instanceof FaFaError && error.code === "BROWSER_NOT_FOUND") {
        return {
          status: "missingBrowser",
          format: input.format,
          appearance: input.appearance,
          errorCode: error.code,
          errorMessage: error.message,
        };
      }
      throw error;
    }
  }

  async planDraft(input: { articlePath: string; accountId?: string }): Promise<WebDraftPlanPayload> {
    const service = await this.ensureService();
    const [plan, userConfig] = await Promise.all([
      service.planDraftPush(input.articlePath, input.accountId),
      loadUserConfig(this.home),
    ]);
    const accountName =
      userConfig.accounts.find((account) => account.id === plan.accountId)?.name ?? plan.accountId;
    return {
      libraryId: this.entry.id,
      articlePath: input.articlePath,
      articleId: plan.articleId,
      accountId: plan.accountId,
      appId: plan.appId,
      accountName,
      buildHash: plan.buildHash,
      action: plan.action,
      uploads: plan.uploads,
      reusedUploads: plan.reusedUploads,
      diagnostics: normalizeDiagnostics(plan.diagnostics),
    };
  }

  async pushDraft(input: {
    articlePath: string;
    accountId?: string;
    expectedBuildHash: string;
    expectedAppId?: string;
    expectedAction?: "create" | "update";
    confirmed: boolean;
  }): Promise<WebDraftPushPayload> {
    const service = await this.ensureService();
    const receipt = await service.pushDraft(input.articlePath, input.accountId, {
      confirmed: input.confirmed,
      expectedBuildHash: input.expectedBuildHash,
      ...(input.expectedAppId ? { expectedAppId: input.expectedAppId } : {}),
      ...(input.expectedAction ? { expectedAction: input.expectedAction } : {}),
    });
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

  async listOperations(limit = 50): Promise<WebOperationSummary[]> {
    const service = await this.ensureService();
    return service.state.listOperations(Math.min(500, Math.max(1, Math.trunc(limit))));
  }
}

export async function inspectBrowserForWeb(
  home: string,
  dependencies: WebServerDependencies,
  browserPath?: string,
): Promise<BrowserRuntimeStatus> {
  return dependencies.inspectBrowser
    ? dependencies.inspectBrowser(home, browserPath)
    : inspectExportBrowser(home, browserPath ? { browserPath } : {});
}

export async function installBrowserForWeb(
  home: string,
  dependencies: WebServerDependencies,
): Promise<BrowserRuntimeStatus> {
  return dependencies.installBrowser ? dependencies.installBrowser(home) : installExportBrowser(home);
}
