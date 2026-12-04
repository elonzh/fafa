import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { FaFaError, type FaFaErrorCode, hasErrors } from "@fafa/domain";
import type { SupportedLocale } from "@fafa/i18n";
import { parse as parseYaml } from "yaml";
import {
  EXPORT_INLINE_BYTE_LIMIT,
  isMissingBrowserError,
  setFrontmatterCodeTheme,
  setFrontmatterImageCaption,
  setFrontmatterTheme,
} from "./model.ts";
import { createOrcaTranslator } from "./panel-i18n.ts";
import type {
  OrcaAccountSummary,
  OrcaArticleSummary,
  OrcaBrowserStatusSummary,
  OrcaCheckArticleResult,
  OrcaDiagnosticSummary,
  OrcaDraftPlanResult,
  OrcaDraftPushResult,
  OrcaExportAppearance,
  OrcaExportArticleResult,
  OrcaExportFormat,
  OrcaOperationSummary,
  OrcaProbeAccountResult,
  OrcaWorkspaceState,
} from "./protocol.ts";

const execFileAsync = promisify(execFile);

export interface BackendProjectSummary {
  contentDirs: string[];
  theme: string;
  codeTheme: string;
  imageCaption: string;
  articles: OrcaArticleSummary[];
}

export interface BackendPreviewResult {
  root: string;
  articlePath: string;
  articleId: string;
  title: string;
  buildHash: string;
  theme: {
    reference: string;
    name: string;
    description: string;
  };
  codeTheme: {
    id: string;
    name: string;
  };
  imageCaption: string;
  diagnostics: OrcaDiagnosticSummary[];
  previewHtml: string;
}

export interface FaFaBackend {
  readonly mode: "application" | "cli";
  defaultHome(): string;
  readProject(root: string, home: string): Promise<BackendProjectSummary>;
  initProject(root: string): Promise<void>;
  setProjectDefaults(input: {
    root: string;
    home: string;
    theme?: string;
    codeTheme?: string;
    imageCaption?: string;
    locale: SupportedLocale;
  }): Promise<void>;
  setArticleOption(input: {
    root: string;
    home: string;
    articlePath: string;
    field: "theme" | "codeTheme" | "imageCaption";
    value: string;
    locale: SupportedLocale;
  }): Promise<BackendPreviewResult>;
  checkArticle(root: string, home: string, articlePath: string): Promise<OrcaCheckArticleResult>;
  buildPreview(
    root: string,
    home: string,
    articlePath: string,
    locale: SupportedLocale,
  ): Promise<BackendPreviewResult>;
  exportArticle(input: {
    root: string;
    home: string;
    articlePath: string;
    format: OrcaExportFormat;
    appearance: OrcaExportAppearance;
    browserPath?: string;
    returnInline?: boolean;
  }): Promise<OrcaExportArticleResult>;
  inspectBrowser(home: string, browserPath?: string): Promise<OrcaBrowserStatusSummary>;
  installBrowser(home: string): Promise<OrcaBrowserStatusSummary>;
  planDraft(input: {
    root: string;
    home: string;
    articlePath: string;
    accountId?: string;
  }): Promise<OrcaDraftPlanResult>;
  pushDraft(input: {
    root: string;
    home: string;
    articlePath: string;
    accountId?: string;
    expectedBuildHash: string;
  }): Promise<OrcaDraftPushResult>;
  listAccounts(home: string): Promise<{ defaultAccount: string | null; items: OrcaAccountSummary[] }>;
  upsertAccount(input: {
    home: string;
    id: string;
    name: string;
    appId: string;
    appSecret?: string;
    test: boolean;
    locale: SupportedLocale;
  }): Promise<void>;
  removeAccount(home: string, accountId: string): Promise<void>;
  probeAccount(home: string, accountId: string): Promise<OrcaProbeAccountResult>;
  listOperations(root: string, home: string, limit: number): Promise<OrcaOperationSummary[]>;
  listPresets(locale: SupportedLocale, home: string): Promise<OrcaWorkspaceState["presets"]>;
}

function mimeTypeForFormat(format: OrcaExportFormat): string {
  if (format === "html") return "text/html; charset=utf-8";
  if (format === "pdf") return "application/pdf";
  return "image/png";
}

function ensureInsideProject(projectRoot: string, candidate: string): string {
  const root = resolve(projectRoot);
  const full = resolve(root, candidate);
  const rel = relative(root, full);
  if (rel.startsWith("..") || isAbsolute(rel) || rel.startsWith(`..${sep}`)) {
    throw new FaFaError("CONFIG_INVALID", `Path escapes project root: ${candidate}`);
  }
  return full;
}

function defaultHomeDir(): string {
  const fromEnv = process.env.FAFA_HOME?.trim();
  return fromEnv ? resolve(fromEnv) : join(homedir(), ".fafa");
}

function normalizeDiagnostics(value: unknown): OrcaDiagnosticSummary[] {
  if (!Array.isArray(value)) return [];
  const items: OrcaDiagnosticSummary[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const severity =
      record.severity === "error" || record.severity === "warning" || record.severity === "info"
        ? record.severity
        : "info";
    const location =
      record.location && typeof record.location === "object"
        ? (record.location as Record<string, unknown>)
        : undefined;
    const line =
      typeof record.line === "number"
        ? record.line
        : typeof location?.line === "number"
          ? location.line
          : undefined;
    items.push({
      code: typeof record.code === "string" ? record.code : "UNKNOWN",
      severity,
      message: typeof record.message === "string" ? record.message : "",
      ...(line !== undefined ? { line } : {}),
    });
  }
  return items;
}

function parseFrontmatterBlock(markdown: string): Record<string, unknown> {
  const opening = markdown.match(/^(?:\uFEFF)?---[ \t]*(?:\r?\n)/);
  if (!opening) return {};
  const bodyStart = opening[0].length;
  const closingPattern = /^---[ \t]*(?:\r?\n|$)/gm;
  closingPattern.lastIndex = bodyStart;
  const closing = closingPattern.exec(markdown);
  if (!closing) return {};
  try {
    const parsed = parseYaml(markdown.slice(bodyStart, closing.index));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

async function readProjectYaml(root: string): Promise<{
  contentDirs: string[];
  theme: string;
  codeTheme: string;
  imageCaption: string;
}> {
  const raw = await readFile(join(root, "fafa.config.yaml"), "utf8");
  const parsed = parseYaml(raw);
  const record =
    parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  const defaults =
    record.defaults && typeof record.defaults === "object" && !Array.isArray(record.defaults)
      ? (record.defaults as Record<string, unknown>)
      : {};
  const contentDirs = Array.isArray(record.contentDirs)
    ? record.contentDirs.filter((item): item is string => typeof item === "string" && item.length > 0)
    : ["."];
  return {
    contentDirs: contentDirs.length > 0 ? contentDirs : ["."],
    theme: typeof defaults.theme === "string" && defaults.theme ? defaults.theme : "default",
    codeTheme:
      typeof defaults.codeTheme === "string" && defaults.codeTheme ? defaults.codeTheme : "github-light",
    imageCaption:
      typeof defaults.imageCaption === "string" && defaults.imageCaption ? defaults.imageCaption : "none",
  };
}

export type CliRunner = (
  executable: string,
  args: string[],
  options: { env: NodeJS.ProcessEnv; cwd?: string },
) => Promise<{ stdout: string; stderr: string; exitCode: number }>;

const defaultCliRunner: CliRunner = async (executable, args, options) => {
  try {
    const result = await execFileAsync(executable, args, {
      env: options.env,
      cwd: options.cwd,
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
    });
    return { stdout: result.stdout ?? "", stderr: result.stderr ?? "", exitCode: 0 };
  } catch (error) {
    const execError = error as NodeJS.ErrnoException & {
      stdout?: string;
      stderr?: string;
      code?: string | number;
    };
    if (execError.code === "ENOENT") {
      throw new FaFaError(
        "CONFIG_INVALID",
        `FaFa CLI executable not found (${executable}). Install fafa CLI or configure "FaFa CLI Executable Path" in Orca Settings -> Plugins -> FaFa.`,
      );
    }
    return {
      stdout: execError.stdout ?? "",
      stderr: execError.stderr ?? (error instanceof Error ? error.message : String(error)),
      exitCode: typeof execError.code === "number" ? execError.code : 1,
    };
  }
};

interface CliEnvelope<T = Record<string, unknown>> {
  ok: boolean;
  data?: T;
  error?: {
    code?: string;
    message?: string;
    details?: Record<string, unknown>;
  };
}

function augmentedPath(currentPath: string | undefined): string {
  const existing = (currentPath ?? "").split(delimiter).filter(Boolean);
  const extras =
    process.platform === "win32"
      ? [join(homedir(), ".local", "bin")]
      : [join(homedir(), ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"];
  for (const dir of extras) {
    if (!existing.includes(dir)) existing.push(dir);
  }
  return existing.join(delimiter);
}

function isSignedElectronHost(): boolean {
  return (
    Boolean((process.versions as Record<string, string | undefined>).electron) ||
    process.execPath.includes("Orca.app")
  );
}

export class CliFaFaBackend implements FaFaBackend {
  readonly mode = "cli" as const;
  private readonly runner: CliRunner;
  private readonly presetCache = new Map<SupportedLocale, OrcaWorkspaceState["presets"]>();

  constructor(
    private readonly cliPathInput = "",
    runner: CliRunner = defaultCliRunner,
  ) {
    this.runner = runner;
  }

  defaultHome(): string {
    return defaultHomeDir();
  }

  private async resolveInvocation(): Promise<{ executable: string; prefixArgs: string[] }> {
    const configured = this.cliPathInput.trim();
    if (configured) return { executable: configured, prefixArgs: [] };

    const homeBin = join(homedir(), ".local", "bin", process.platform === "win32" ? "fafa.cmd" : "fafa");
    try {
      await access(homeBin);
      return { executable: homeBin, prefixArgs: [] };
    } catch {
      // Fall through to monorepo sibling CLI or PATH lookup.
    }

    try {
      const workerDir = dirname(fileURLToPath(import.meta.url));
      const monorepoCli = resolve(workerDir, "../../../cli/dist/bin.js");
      await access(monorepoCli);
      return { executable: "node", prefixArgs: [monorepoCli] };
    } catch {
      // Not inside monorepo; fall back to PATH lookup.
    }

    return { executable: process.platform === "win32" ? "fafa.cmd" : "fafa", prefixArgs: [] };
  }

  private async runJson<T>(
    args: string[],
    options: {
      home?: string;
      locale?: SupportedLocale;
      cwd?: string;
      extraEnv?: Record<string, string>;
      allowFailure?: boolean;
    } = {},
  ): Promise<CliEnvelope<T>> {
    const { executable, prefixArgs } = await this.resolveInvocation();
    const fullArgs = [...prefixArgs, "--json", ...(options.home ? ["--home", options.home] : []), ...args];
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: augmentedPath(process.env.PATH),
      ...(options.home ? { FAFA_HOME: options.home } : {}),
      ...(options.locale ? { FAFA_LANGUAGE: options.locale } : {}),
      ...options.extraEnv,
    };
    const result = await this.runner(executable, fullArgs, {
      env,
      ...(options.cwd ? { cwd: options.cwd } : {}),
    });

    const trimmed = result.stdout.trim();
    if (!trimmed) {
      if (result.exitCode === 0) return { ok: true, data: {} as T };
      throw new FaFaError("CHECK_FAILED", result.stderr.trim() || `fafa exited with ${result.exitCode}`);
    }

    let parsed: CliEnvelope<T>;
    try {
      parsed = JSON.parse(trimmed) as CliEnvelope<T>;
    } catch {
      throw new FaFaError(
        "CHECK_FAILED",
        result.stderr.trim() || `Unexpected non-JSON output from fafa CLI: ${trimmed.slice(0, 200)}`,
      );
    }

    if (!parsed.ok && !options.allowFailure) {
      const code = (parsed.error?.code ?? "CHECK_FAILED") as FaFaErrorCode;
      throw new FaFaError(
        code,
        parsed.error?.message || result.stderr.trim() || "FaFa CLI command failed",
        parsed.error?.details,
      );
    }

    return parsed;
  }

  async readProject(root: string, home: string): Promise<BackendProjectSummary> {
    const [config, listed] = await Promise.all([
      readProjectYaml(root),
      this.runJson<{ articles: OrcaArticleSummary[] }>(["--project", root, "articles"], { home }),
    ]);
    return {
      ...config,
      articles: listed.data?.articles ?? [],
    };
  }

  async initProject(root: string): Promise<void> {
    await this.runJson(["init", root]);
  }

  async setProjectDefaults(input: {
    root: string;
    home: string;
    theme?: string;
    codeTheme?: string;
    imageCaption?: string;
    locale: SupportedLocale;
  }): Promise<void> {
    if (input.theme !== undefined) {
      const isFile = input.theme.endsWith(".css") || input.theme.includes("/") || input.theme.includes("\\");
      await this.runJson(
        ["--project", input.root, "theme", "set", isFile ? "--file" : "--preset", input.theme],
        { home: input.home, locale: input.locale },
      );
    }
    if (input.codeTheme !== undefined) {
      await this.runJson(["--project", input.root, "code-theme", "set", "--preset", input.codeTheme], {
        home: input.home,
        locale: input.locale,
      });
    }
    if (input.imageCaption !== undefined) {
      await this.runJson(["--project", input.root, "image-caption", "set", "--mode", input.imageCaption], {
        home: input.home,
        locale: input.locale,
      });
    }
  }

  async setArticleOption(input: {
    root: string;
    home: string;
    articlePath: string;
    field: "theme" | "codeTheme" | "imageCaption";
    value: string;
    locale: SupportedLocale;
  }): Promise<BackendPreviewResult> {
    const t = createOrcaTranslator(input.locale);
    const fullPath = ensureInsideProject(input.root, input.articlePath);
    const previous = await readFile(fullPath, "utf8");
    const updated =
      input.field === "theme"
        ? setFrontmatterTheme(previous, input.value, t)
        : input.field === "codeTheme"
          ? setFrontmatterCodeTheme(previous, input.value, t)
          : setFrontmatterImageCaption(previous, input.value, t);

    if (updated !== previous) {
      const tempPath = `${fullPath}.${process.pid}.tmp`;
      await writeFile(tempPath, updated, "utf8");
      await rename(tempPath, fullPath);
    }

    try {
      return await this.buildPreview(input.root, input.home, input.articlePath, input.locale);
    } catch (error) {
      if (updated !== previous) {
        const rollbackPath = `${fullPath}.${process.pid}.rollback.tmp`;
        await writeFile(rollbackPath, previous, "utf8");
        await rename(rollbackPath, fullPath);
      }
      throw error;
    }
  }

  async checkArticle(root: string, home: string, articlePath: string): Promise<OrcaCheckArticleResult> {
    const fullPath = ensureInsideProject(root, articlePath);
    const [markdown, response] = await Promise.all([
      readFile(fullPath, "utf8"),
      this.runJson<{
        articleId?: string;
        buildHash?: string;
        diagnostics?: unknown[];
      }>(["--project", root, "check", articlePath], { home, allowFailure: true }),
    ]);

    const frontmatter = parseFrontmatterBlock(markdown);
    const title =
      typeof frontmatter.title === "string" && frontmatter.title.trim()
        ? frontmatter.title.trim()
        : basename(articlePath, ".md");

    if (response.ok && response.data) {
      const diagnostics = normalizeDiagnostics(response.data.diagnostics);
      return {
        root,
        articlePath,
        articleId: response.data.articleId ?? basename(articlePath, ".md"),
        title,
        buildHash: response.data.buildHash ?? "",
        ok: !hasErrors(diagnostics),
        errorCount: diagnostics.filter((item) => item.severity === "error").length,
        warningCount: diagnostics.filter((item) => item.severity === "warning").length,
        diagnostics,
      };
    }

    if (response.error?.code === "CHECK_FAILED") {
      const diagnostics = normalizeDiagnostics(response.error.details?.diagnostics);
      const errorCount = diagnostics.filter((item) => item.severity === "error").length;
      const warningCount = diagnostics.filter((item) => item.severity === "warning").length;
      return {
        root,
        articlePath,
        articleId: basename(articlePath, ".md"),
        title,
        buildHash: "",
        ok: false,
        errorCount: errorCount || 1,
        warningCount,
        diagnostics:
          diagnostics.length > 0
            ? diagnostics
            : [
                {
                  code: "CHECK_FAILED",
                  severity: "error",
                  message: response.error.message ?? "Article validation failed",
                },
              ],
      };
    }

    throw new FaFaError(
      (response.error?.code ?? "CHECK_FAILED") as FaFaErrorCode,
      response.error?.message ?? "Article check failed",
      response.error?.details,
    );
  }

  async buildPreview(
    root: string,
    home: string,
    articlePath: string,
    locale: SupportedLocale,
  ): Promise<BackendPreviewResult> {
    const fullPath = ensureInsideProject(root, articlePath);
    const tempOut = join(tmpdir(), `fafa-orca-preview-${randomUUID()}.html`);
    try {
      const [markdown, projectYaml, presets, rendered] = await Promise.all([
        readFile(fullPath, "utf8"),
        readProjectYaml(root),
        this.listPresets(locale, home),
        this.runJson<{
          articleId: string;
          buildHash: string;
          output: string;
          diagnostics?: unknown[];
        }>(["--project", root, "render", articlePath, "--out", tempOut], { home, locale }),
      ]);
      const previewHtml = await readFile(rendered.data?.output ?? tempOut, "utf8");
      const frontmatter = parseFrontmatterBlock(markdown);
      const themeRef =
        typeof frontmatter.theme === "string" && frontmatter.theme.trim()
          ? frontmatter.theme.trim()
          : projectYaml.theme;
      const codeThemeId =
        typeof frontmatter.codeTheme === "string" && frontmatter.codeTheme.trim()
          ? frontmatter.codeTheme.trim()
          : projectYaml.codeTheme;
      const imageCaption =
        typeof frontmatter.imageCaption === "string" && frontmatter.imageCaption.trim()
          ? frontmatter.imageCaption.trim()
          : projectYaml.imageCaption;
      const themePreset = presets.themes.find((item) => item.id === themeRef);
      const codePreset = presets.codeThemes.find((item) => item.id === codeThemeId);
      const title =
        typeof frontmatter.title === "string" && frontmatter.title.trim()
          ? frontmatter.title.trim()
          : (rendered.data?.articleId ?? basename(articlePath, ".md"));

      return {
        root,
        articlePath,
        articleId: rendered.data?.articleId ?? basename(articlePath, ".md"),
        title,
        buildHash: rendered.data?.buildHash ?? "",
        theme: {
          reference: themeRef,
          name: themePreset?.name ?? themeRef,
          description: themePreset?.description ?? "",
        },
        codeTheme: {
          id: codeThemeId,
          name: codePreset?.name ?? codeThemeId,
        },
        imageCaption,
        diagnostics: normalizeDiagnostics(rendered.data?.diagnostics),
        previewHtml,
      };
    } finally {
      await rm(tempOut, { force: true }).catch(() => {});
    }
  }

  async exportArticle(input: {
    root: string;
    home: string;
    articlePath: string;
    format: OrcaExportFormat;
    appearance: OrcaExportAppearance;
    browserPath?: string;
    returnInline?: boolean;
  }): Promise<OrcaExportArticleResult> {
    const args = [
      "--project",
      input.root,
      "export",
      input.articlePath,
      "--format",
      input.format,
      "--appearance",
      input.appearance,
      ...(input.browserPath ? ["--browser-path", input.browserPath] : []),
    ];

    const response = await this.runJson<{
      format: OrcaExportFormat;
      appearance: OrcaExportAppearance;
      output: string;
      buildHash: string;
    }>(args, { home: input.home, allowFailure: true });

    if (!response.ok) {
      if (response.error?.code === "BROWSER_NOT_FOUND") {
        return {
          status: "missingBrowser",
          format: input.format,
          appearance: input.appearance,
          errorCode: "BROWSER_NOT_FOUND",
          errorMessage: response.error.message ?? "No Chromium browser runtime found",
        };
      }
      throw new FaFaError(
        (response.error?.code ?? "EXPORT_FAILED") as FaFaErrorCode,
        response.error?.message ?? "Export failed",
        response.error?.details,
      );
    }

    const cliOutput = response.data?.output;
    if (!cliOutput) {
      throw new FaFaError("EXPORT_FAILED", "FaFa CLI returned no export output path");
    }

    const filename = basename(cliOutput);
    const bytes = await readFile(cliOutput);
    const mimeType = mimeTypeForFormat(input.format);

    if (input.returnInline && bytes.byteLength <= EXPORT_INLINE_BYTE_LIMIT) {
      if (input.format === "html") {
        return {
          status: "exported",
          format: input.format,
          appearance: input.appearance,
          filename,
          mimeType,
          bytesLength: bytes.byteLength,
          buildHash: response.data?.buildHash,
          inlineText: bytes.toString("utf8"),
        };
      }
      return {
        status: "exported",
        format: input.format,
        appearance: input.appearance,
        filename,
        mimeType,
        bytesLength: bytes.byteLength,
        buildHash: response.data?.buildHash,
        inlineBase64: bytes.toString("base64"),
      };
    }

    const articleDirOutput = join(input.root, dirname(input.articlePath), filename);
    await mkdir(dirname(articleDirOutput), { recursive: true });
    await writeFile(articleDirOutput, bytes);

    return {
      status: "exported",
      format: input.format,
      appearance: input.appearance,
      filename,
      outputPath: articleDirOutput,
      mimeType,
      bytesLength: bytes.byteLength,
      buildHash: response.data?.buildHash,
    };
  }

  async inspectBrowser(home: string, browserPath?: string): Promise<OrcaBrowserStatusSummary> {
    const response = await this.runJson<{
      status: "ready" | "missing";
      source: string;
      executablePath?: string;
      channel?: string;
    }>(["browser", "status", ...(browserPath ? ["--browser-path", browserPath] : [])], { home });
    const data = response.data;
    if (!data || data.status !== "ready") {
      return { available: false, source: data?.source ?? "missing" };
    }
    return {
      available: true,
      source: data.source,
      ...(data.executablePath ? { executablePath: data.executablePath } : {}),
      ...(data.channel ? { channel: data.channel } : {}),
    };
  }

  async installBrowser(home: string): Promise<OrcaBrowserStatusSummary> {
    const response = await this.runJson<{
      status: "ready" | "missing";
      source: string;
      executablePath?: string;
      channel?: string;
    }>(["browser", "install"], { home });
    const data = response.data;
    return {
      available: data?.status === "ready",
      source: data?.source ?? "managed",
      ...(data?.executablePath ? { executablePath: data.executablePath } : {}),
      ...(data?.channel ? { channel: data.channel } : {}),
    };
  }

  async planDraft(input: {
    root: string;
    home: string;
    articlePath: string;
    accountId?: string;
  }): Promise<OrcaDraftPlanResult> {
    const [response, accounts] = await Promise.all([
      this.runJson<{
        articleId: string;
        accountId: string;
        buildHash: string;
        action: "create" | "update";
        uploads: number;
        reusedUploads: number;
        diagnostics?: unknown[];
      }>(
        [
          "--project",
          input.root,
          "draft",
          "push",
          input.articlePath,
          "--dry-run",
          ...(input.accountId ? ["--account", input.accountId] : []),
        ],
        { home: input.home },
      ),
      this.listAccounts(input.home),
    ]);
    const plan = response.data!;
    const accountName = accounts.items.find((item) => item.id === plan.accountId)?.name ?? plan.accountId;
    return {
      root: input.root,
      articlePath: input.articlePath,
      articleId: plan.articleId,
      accountId: plan.accountId,
      accountName,
      buildHash: plan.buildHash,
      action: plan.action,
      uploads: plan.uploads,
      reusedUploads: plan.reusedUploads,
      diagnostics: normalizeDiagnostics(plan.diagnostics),
    };
  }

  async pushDraft(input: {
    root: string;
    home: string;
    articlePath: string;
    accountId?: string;
    expectedBuildHash: string;
  }): Promise<OrcaDraftPushResult> {
    const freshPlan = await this.planDraft(input);
    if (freshPlan.buildHash !== input.expectedBuildHash) {
      throw new FaFaError(
        "STALE_BUILD",
        "Source content or assets changed after preflight. Run preflight again before pushing.",
      );
    }

    const response = await this.runJson<OrcaDraftPushResult>(
      ["--project", input.root, "draft", "push", input.articlePath, "--account", freshPlan.accountId],
      { home: input.home },
    );
    return response.data!;
  }

  async listAccounts(home: string): Promise<{ defaultAccount: string | null; items: OrcaAccountSummary[] }> {
    const response = await this.runJson<{
      defaultAccount?: string;
      accounts?: OrcaAccountSummary[];
    }>(["account", "list"], { home });
    return {
      defaultAccount: response.data?.defaultAccount ?? null,
      items: response.data?.accounts ?? [],
    };
  }

  async upsertAccount(input: {
    home: string;
    id: string;
    name: string;
    appId: string;
    appSecret?: string;
    test: boolean;
    locale: SupportedLocale;
  }): Promise<void> {
    const args = [
      "account",
      "add",
      "--id",
      input.id,
      "--name",
      input.name,
      "--app-id",
      input.appId,
      ...(input.test ? ["--test"] : []),
      ...(input.appSecret ? ["--app-secret-env", "FAFA_ORCA_ACCOUNT_SECRET"] : []),
    ];
    await this.runJson(args, {
      home: input.home,
      locale: input.locale,
      ...(input.appSecret ? { extraEnv: { FAFA_ORCA_ACCOUNT_SECRET: input.appSecret } } : {}),
    });
  }

  async removeAccount(home: string, accountId: string): Promise<void> {
    await this.runJson(["account", "remove", accountId], { home });
  }

  async probeAccount(home: string, accountId: string): Promise<OrcaProbeAccountResult> {
    const [accounts, response] = await Promise.all([
      this.listAccounts(home),
      this.runJson<{ accountId: string; ok: boolean; checkedAt: string }>(["account", "probe", accountId], {
        home,
      }),
    ]);
    const account = accounts.items.find((item) => item.id === accountId);
    return {
      accountId,
      name: account?.name ?? accountId,
      checkedAt: response.data?.checkedAt ?? new Date().toISOString(),
      ok: Boolean(response.data?.ok),
    };
  }

  async listOperations(root: string, home: string, limit: number): Promise<OrcaOperationSummary[]> {
    const response = await this.runJson<{ operations?: OrcaOperationSummary[] }>(
      ["--project", root, "operations", "--limit", String(limit)],
      { home },
    );
    return response.data?.operations ?? [];
  }

  async listPresets(locale: SupportedLocale, home: string): Promise<OrcaWorkspaceState["presets"]> {
    const cached = this.presetCache.get(locale);
    if (cached) return cached;
    const [themes, codeThemes, captions] = await Promise.all([
      this.runJson<{ presets?: { id: string; name: string; description?: string }[] }>(["theme", "list"], {
        home,
        locale,
      }),
      this.runJson<{ presets?: { id: string; name: string }[] }>(["code-theme", "list"], {
        home,
        locale,
      }),
      this.runJson<{ modes?: { id: string; name: string; description?: string }[] }>(
        ["image-caption", "list"],
        { home, locale },
      ),
    ]);
    const result: OrcaWorkspaceState["presets"] = {
      themes: themes.data?.presets ?? [],
      codeThemes: codeThemes.data?.presets ?? [],
      imageCaptions: captions.data?.modes ?? [],
    };
    this.presetCache.set(locale, result);
    return result;
  }
}

export interface ApplicationModules {
  application: typeof import("@fafa/application");
  config: typeof import("@fafa/config");
  exporter: typeof import("@fafa/exporter");
  rendererWechat: typeof import("@fafa/renderer-wechat");
  wechatAdapter: typeof import("@fafa/wechat-adapter");
}

export type OrcaWechatClient = NonNullable<import("@fafa/application").FaFaServiceOptions["wechat"]>;

export interface ApplicationBackendOverrides {
  openService?: (
    root: string,
    options: import("@fafa/application").FaFaServiceOptions,
  ) => Promise<import("@fafa/application").FaFaService>;
  createWechatClient?: (home: string) => OrcaWechatClient;
  inspectBrowser?: (
    home: string,
    browserPath?: string,
  ) => Promise<import("@fafa/exporter").BrowserRuntimeStatus>;
  installBrowser?: (home: string) => Promise<import("@fafa/exporter").BrowserRuntimeStatus>;
}

let cachedApplicationModulesPromise: Promise<ApplicationModules | null> | undefined;

export async function tryLoadApplicationModules(): Promise<ApplicationModules | null> {
  if (isSignedElectronHost()) return null;
  if (!cachedApplicationModulesPromise) {
    cachedApplicationModulesPromise = (async () => {
      try {
        const names = [
          "@fafa/application",
          "@fafa/config",
          "@fafa/exporter",
          "@fafa/renderer-wechat",
          "@fafa/wechat-adapter",
        ] as const;
        const [application, config, exporter, rendererWechat, wechatAdapter] = await Promise.all(
          names.map((specifier) => import(/* @vite-ignore */ specifier)),
        );
        return {
          application,
          config,
          exporter,
          rendererWechat,
          wechatAdapter,
        } as ApplicationModules;
      } catch {
        return null;
      }
    })();
  }
  return cachedApplicationModulesPromise;
}

export class ApplicationFaFaBackend implements FaFaBackend {
  readonly mode = "application" as const;

  constructor(
    private readonly modules: ApplicationModules,
    private readonly overrides: ApplicationBackendOverrides = {},
  ) {}

  defaultHome(): string {
    return this.modules.config.getFaFaHome();
  }

  private createWechat(home: string): OrcaWechatClient {
    return this.overrides.createWechatClient
      ? this.overrides.createWechatClient(home)
      : this.modules.wechatAdapter.createDefaultWechatClient(home);
  }

  private async withService<T>(
    root: string,
    home: string,
    fn: (service: import("@fafa/application").FaFaService) => Promise<T>,
  ): Promise<T> {
    const options = { home, wechat: this.createWechat(home) };
    const service = this.overrides.openService
      ? await this.overrides.openService(root, options)
      : await this.modules.application.FaFaService.open(root, options);
    try {
      return await fn(service);
    } finally {
      service.close();
    }
  }

  async readProject(root: string, home: string): Promise<BackendProjectSummary> {
    return this.withService(root, home, async (service) => ({
      contentDirs: service.project.config.contentDirs,
      theme: service.project.config.defaults.theme,
      codeTheme: service.project.config.defaults.codeTheme,
      imageCaption: service.project.config.defaults.imageCaption,
      articles: await service.listArticles(),
    }));
  }

  async initProject(root: string): Promise<void> {
    await this.modules.config.createProject(root);
  }

  async setProjectDefaults(input: {
    root: string;
    home: string;
    theme?: string;
    codeTheme?: string;
    imageCaption?: string;
    locale: SupportedLocale;
  }): Promise<void> {
    if (input.theme !== undefined) {
      const theme = await this.modules.rendererWechat.resolveWechatTheme(
        input.root,
        input.theme,
        input.locale,
      );
      await this.modules.config.setProjectDefaultTheme(input.root, theme.reference);
    }
    if (input.codeTheme !== undefined) {
      const codeTheme = this.modules.rendererWechat.resolveCodeHighlightTheme(input.codeTheme, input.locale);
      await this.modules.config.setProjectDefaultCodeTheme(input.root, codeTheme.id);
    }
    if (input.imageCaption !== undefined) {
      const mode = this.modules.rendererWechat.resolveImageCaptionMode(input.imageCaption);
      await this.modules.config.setProjectDefaultImageCaption(input.root, mode);
    }
  }

  async setArticleOption(input: {
    root: string;
    home: string;
    articlePath: string;
    field: "theme" | "codeTheme" | "imageCaption";
    value: string;
    locale: SupportedLocale;
  }): Promise<BackendPreviewResult> {
    const t = createOrcaTranslator(input.locale);
    const fullPath = this.modules.config.resolveInsideProject(input.root, input.articlePath);
    const current = await readFile(fullPath, "utf8");
    let updated: string;

    if (input.field === "theme") {
      const theme = await this.modules.rendererWechat.resolveWechatTheme(
        input.root,
        input.value,
        input.locale,
      );
      updated = setFrontmatterTheme(current, theme.reference, t);
    } else if (input.field === "codeTheme") {
      const codeTheme = this.modules.rendererWechat.resolveCodeHighlightTheme(input.value, input.locale);
      updated = setFrontmatterCodeTheme(current, codeTheme.id, t);
    } else {
      const caption = this.modules.rendererWechat.resolveImageCaptionMode(input.value);
      updated = setFrontmatterImageCaption(current, caption, t);
    }

    if (updated !== current) {
      const tempPath = `${fullPath}.${process.pid}.tmp`;
      await writeFile(tempPath, updated, "utf8");
      await rename(tempPath, fullPath);
    }

    return this.buildPreview(input.root, input.home, input.articlePath, input.locale);
  }

  async checkArticle(root: string, home: string, articlePath: string): Promise<OrcaCheckArticleResult> {
    const build = await this.withService(root, home, (service) => service.build(articlePath));
    const diagnostics = build.artifact.diagnostics.map((item) => ({
      code: item.code,
      severity: item.severity,
      message: item.message,
      ...(item.location?.line !== undefined ? { line: item.location.line } : {}),
    }));
    return {
      root,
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

  async buildPreview(
    root: string,
    home: string,
    articlePath: string,
    locale: SupportedLocale,
  ): Promise<BackendPreviewResult> {
    const build = await this.withService(root, home, (service) => service.build(articlePath));
    const presetName = this.modules.rendererWechat
      .listWechatThemePresets(locale)
      .find((preset) => preset.id === build.theme.reference)?.name;
    return {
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
      previewHtml: build.previewHtml,
    };
  }

  async exportArticle(input: {
    root: string;
    home: string;
    articlePath: string;
    format: OrcaExportFormat;
    appearance: OrcaExportAppearance;
    browserPath?: string;
    returnInline?: boolean;
  }): Promise<OrcaExportArticleResult> {
    try {
      const exported = await this.withService(input.root, input.home, (service) =>
        service.exportArticle(input.articlePath, {
          format: input.format,
          appearance: input.appearance,
          ...(input.browserPath ? { browserPath: input.browserPath } : {}),
        }),
      );
      const filename = this.modules.exporter.exportFilename(
        exported.articleId,
        input.format,
        input.appearance,
      );
      const outputPath = join(input.root, dirname(input.articlePath), filename);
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

  async inspectBrowser(home: string, browserPath?: string): Promise<OrcaBrowserStatusSummary> {
    const status = this.overrides.inspectBrowser
      ? await this.overrides.inspectBrowser(home, browserPath)
      : await this.modules.application.inspectExportBrowser(home, browserPath ? { browserPath } : {});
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

  async installBrowser(home: string): Promise<OrcaBrowserStatusSummary> {
    const status = this.overrides.installBrowser
      ? await this.overrides.installBrowser(home)
      : await this.modules.application.installExportBrowser(home);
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

  async planDraft(input: {
    root: string;
    home: string;
    articlePath: string;
    accountId?: string;
  }): Promise<OrcaDraftPlanResult> {
    const [plan, userConfig] = await Promise.all([
      this.withService(input.root, input.home, (service) =>
        service.planDraftPush(input.articlePath, input.accountId),
      ),
      this.modules.config.loadUserConfig(input.home),
    ]);
    const accountName =
      userConfig.accounts.find((account) => account.id === plan.accountId)?.name ?? plan.accountId;
    return {
      root: input.root,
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
    home: string;
    articlePath: string;
    accountId?: string;
    expectedBuildHash: string;
  }): Promise<OrcaDraftPushResult> {
    const receipt = await this.withService(input.root, input.home, async (service) => {
      const freshPlan = await service.planDraftPush(input.articlePath, input.accountId);
      if (freshPlan.buildHash !== input.expectedBuildHash) {
        throw new FaFaError(
          "STALE_BUILD",
          "Source content or assets changed after preflight. Run preflight again before pushing.",
        );
      }
      return service.pushDraft(input.articlePath, freshPlan.accountId);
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

  async listAccounts(home: string): Promise<{ defaultAccount: string | null; items: OrcaAccountSummary[] }> {
    const publicAccounts = this.modules.config.toPublicUserConfig(
      await this.modules.config.loadUserConfig(home),
    );
    return {
      defaultAccount: publicAccounts.defaultAccount ?? null,
      items: publicAccounts.accounts,
    };
  }

  async upsertAccount(input: {
    home: string;
    id: string;
    name: string;
    appId: string;
    appSecret?: string;
    test: boolean;
    locale: SupportedLocale;
  }): Promise<void> {
    await this.modules.config.upsertAccount(
      {
        id: input.id,
        name: input.name,
        appId: input.appId,
        platform: "wechat",
        test: input.test,
        ...(input.appSecret ? { appSecret: input.appSecret } : {}),
      },
      input.home,
    );
  }

  async removeAccount(home: string, accountId: string): Promise<void> {
    await this.modules.config.removeAccount(accountId, home);
  }

  async probeAccount(home: string, accountId: string): Promise<OrcaProbeAccountResult> {
    const [config, credential] = await Promise.all([
      this.modules.config.loadUserConfig(home),
      this.modules.config.resolveWechatCredential(accountId, home),
    ]);
    const account = config.accounts.find((item) => item.id === accountId);
    const probe = await this.createWechat(home).probeDraftCapability(credential);
    return {
      accountId,
      name: account?.name ?? accountId,
      checkedAt: probe.checkedAt,
      ok: probe.ok,
    };
  }

  async listOperations(root: string, home: string, limit: number): Promise<OrcaOperationSummary[]> {
    return this.withService(root, home, async (service) => service.state.listOperations(limit));
  }

  async listPresets(locale: SupportedLocale): Promise<OrcaWorkspaceState["presets"]> {
    return {
      themes: this.modules.rendererWechat.listWechatThemePresets(locale).map((theme) => ({
        id: theme.id,
        name: theme.name,
        description: theme.description,
      })),
      codeThemes: this.modules.rendererWechat.listCodeHighlightThemes(locale).map((theme) => ({
        id: theme.id,
        name: theme.name,
      })),
      imageCaptions: this.modules.rendererWechat.listImageCaptionModes(locale).map((mode) => ({
        id: mode.id,
        name: mode.name,
        description: mode.description,
      })),
    };
  }
}
