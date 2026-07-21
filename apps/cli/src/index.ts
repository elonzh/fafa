import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { BuildResult, FaFaService } from "@fafa/application";
import {
  createProject,
  getFaFaHome,
  loadProject,
  loadUserConfig,
  removeAccount,
  resolveWechatCredential,
  setProjectDefaultCodeTheme,
  setProjectDefaultImageCaption,
  setProjectDefaultTheme,
  toPublicUserConfig,
  upsertAccount,
} from "@fafa/config";
import { type Diagnostic, FaFaError, hasErrors } from "@fafa/domain";
import { type SupportedLocale, createTranslator, localeFromEnvironment, normalizeLocale } from "@fafa/i18n";
import {
  listCodeHighlightThemes,
  listImageCaptionModes,
  listWechatThemePresets,
  resolveCodeHighlightTheme,
  resolveImageCaptionMode,
  resolveWechatTheme,
} from "@fafa/renderer-wechat";
import { createDefaultWechatClient } from "@fafa/wechat-adapter";
import { Command, CommanderError } from "commander";
import cliManifest from "../package.json" with { type: "json" };

export interface CliIo {
  stdout(message: string): void;
  stderr(message: string): void;
  readStdin(): Promise<string>;
}

interface GlobalOptions {
  json?: boolean;
  project?: string;
  home?: string;
  language?: string;
}

const cliMessages = {
  en: {
    "app.description": "FaFa local-first content rendering and platform draft delivery",
    "option.json": "write a stable JSON result to stdout",
    "option.project": "project path (defaults to the current directory)",
    "option.home": "user configuration directory (or use FAFA_HOME)",
    "option.language": "interface language: en or zh-CN (or use FAFA_LANGUAGE)",
    "init.description": "create a FaFa project",
    "init.success": "Created {root}",
    "articles.description": "list local source articles",
    "articles.count": "{count} article(s)",
    "theme.description": "manage WeChat CSS themes",
    "theme.list.description": "list built-in themes",
    "theme.list.count": "{count} built-in theme(s)",
    "theme.set.description": "set the project default theme",
    "theme.set.preset": "built-in theme id",
    "theme.set.file": "project-local CSS theme file",
    "theme.set.choice": "Specify exactly one of --preset or --file",
    "theme.set.unknown": "Unknown built-in WeChat theme: {id}",
    "theme.set.success": "Set project theme to {reference}",
    "codeTheme.description": "manage Shiki code themes",
    "codeTheme.list.description": "list built-in Shiki code themes",
    "codeTheme.list.count": "{count} Shiki code theme(s)",
    "codeTheme.set.description": "set the project default Shiki code theme",
    "codeTheme.set.preset": "built-in Shiki code theme id",
    "codeTheme.set.success": "Set project code theme to {reference}",
    "caption.description": "manage image caption modes",
    "caption.list.description": "list supported image caption modes",
    "caption.list.count": "{count} image caption mode(s)",
    "caption.set.description": "set the project default image caption mode",
    "caption.set.mode": "image caption mode id",
    "caption.set.success": "Set project image caption mode to {reference}",
    "stdin.sourcePath": "Reading Markdown from stdin requires --source-path",
    "check.failed": "Article failed validation",
    "check.description": "validate an article without network access",
    "sourcePath.description": "existing note identity and asset base for stdin",
    "check.success": "Check passed: {articleId}",
    "render.description": "render an offline WeChat preview",
    "render.output": "preview output path",
    "render.success": "Rendered {output}",
    "draft.description": "manage platform drafts",
    "draft.push.description": "create or update a WeChat draft",
    "draft.account": "target WeChat account",
    "draft.dryRun": "plan without remote calls",
    "draft.planFailed": "Draft plan failed validation",
    "draft.planSuccess": "Dry run: {action} draft, upload {uploads}, reuse {reused}",
    "draft.pushSuccess": "{action} WeChat draft {mediaId}",
    "draft.created": "Created",
    "draft.updated": "Updated",
    "operations.description": "list recent local operations",
    "operations.limit": "maximum records",
    "operations.limitError": "--limit must be an integer from 1 to 500",
    "operations.count": "{count} operation(s)",
    "account.description": "manage WeChat accounts and credentials",
    "account.add.description": "add or update an account",
    "account.id": "stable local account id",
    "account.name": "display name",
    "account.appId": "WeChat AppID",
    "account.test": "mark as a test account",
    "account.secretEnv": "read AppSecret from this environment variable and store it in config",
    "account.emptyEnv": "Environment variable {name} is empty",
    "account.saved": "Saved account {id}",
    "account.list.description": "list configured accounts (never prints secrets)",
    "account.count": "{count} account(s)",
    "account.remove.description": "remove an account and its stored credential",
    "account.removed": "Removed account {id}",
    "account.probe.description": "verify token and draft API capability without changing drafts",
    "account.available": "Account {id} draft API is available",
    "language.unsupported": "Unsupported language: {language}. Use en or zh-CN.",
  },
  "zh-CN": {
    "app.description": "FaFa 本地优先内容渲染与平台草稿投递工具",
    "option.json": "将稳定的 JSON 结果写入标准输出",
    "option.project": "项目路径（默认使用当前目录）",
    "option.home": "用户配置目录（也可使用 FAFA_HOME）",
    "option.language": "界面语言：en 或 zh-CN（也可使用 FAFA_LANGUAGE）",
    "init.description": "创建 FaFa 项目",
    "init.success": "已创建 {root}",
    "articles.description": "列出本地源文稿",
    "articles.count": "共 {count} 篇源文稿",
    "theme.description": "管理微信公众号 CSS 主题",
    "theme.list.description": "列出内置主题",
    "theme.list.count": "共 {count} 个内置主题",
    "theme.set.description": "设置项目默认主题",
    "theme.set.preset": "内置主题 ID",
    "theme.set.file": "项目内 CSS 主题文件",
    "theme.set.choice": "--preset 与 --file 必须且只能指定一个",
    "theme.set.unknown": "未知的内置微信主题：{id}",
    "theme.set.success": "项目主题已设为 {reference}",
    "codeTheme.description": "管理 Shiki 代码主题",
    "codeTheme.list.description": "列出内置 Shiki 代码主题",
    "codeTheme.list.count": "共 {count} 个 Shiki 代码主题",
    "codeTheme.set.description": "设置项目默认 Shiki 代码主题",
    "codeTheme.set.preset": "内置 Shiki 代码主题 ID",
    "codeTheme.set.success": "项目代码主题已设为 {reference}",
    "caption.description": "管理图片图注模式",
    "caption.list.description": "列出支持的图片图注模式",
    "caption.list.count": "共 {count} 个图片图注模式",
    "caption.set.description": "设置项目默认图片图注模式",
    "caption.set.mode": "图片图注模式 ID",
    "caption.set.success": "项目图片图注模式已设为 {reference}",
    "stdin.sourcePath": "从标准输入读取 Markdown 时必须提供 --source-path",
    "check.failed": "源文稿校验未通过",
    "check.description": "离线校验源文稿",
    "sourcePath.description": "标准输入对应的现有笔记身份与素材基准路径",
    "check.success": "校验通过：{articleId}",
    "render.description": "生成离线微信预览",
    "render.output": "预览输出路径",
    "render.success": "已渲染 {output}",
    "draft.description": "管理平台草稿",
    "draft.push.description": "创建或更新微信公众号草稿",
    "draft.account": "目标微信公众号账号",
    "draft.dryRun": "只生成计划，不调用远端接口",
    "draft.planFailed": "草稿投递预检未通过",
    "draft.planSuccess": "预检：{action}草稿，上传 {uploads} 个素材，复用 {reused} 个素材",
    "draft.pushSuccess": "{action}微信公众号草稿 {mediaId}",
    "draft.created": "已创建",
    "draft.updated": "已更新",
    "operations.description": "列出最近的本地操作",
    "operations.limit": "最大记录数",
    "operations.limitError": "--limit 必须是 1 到 500 之间的整数",
    "operations.count": "共 {count} 条操作",
    "account.description": "管理微信公众号账号与凭据",
    "account.add.description": "添加或更新账号",
    "account.id": "稳定的本地账号 ID",
    "account.name": "显示名称",
    "account.appId": "微信公众号 AppID",
    "account.test": "标记为测试账号",
    "account.secretEnv": "从此环境变量读取 AppSecret 并保存到配置",
    "account.emptyEnv": "环境变量 {name} 为空",
    "account.saved": "已保存账号 {id}",
    "account.list.description": "列出已配置账号（绝不输出凭据）",
    "account.count": "共 {count} 个账号",
    "account.remove.description": "移除账号及其已保存凭据",
    "account.removed": "已移除账号 {id}",
    "account.probe.description": "在不修改草稿的前提下验证 Token 与草稿接口能力",
    "account.available": "账号 {id} 的草稿接口可用",
    "language.unsupported": "不支持语言 {language}，请使用 en 或 zh-CN。",
  },
} as const;

const defaultIo: CliIo = {
  stdout: (message) => process.stdout.write(message),
  stderr: (message) => process.stderr.write(message),
  readStdin: async () => {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    return Buffer.concat(chunks).toString("utf8");
  },
};

function line(value: string): string {
  return value.endsWith("\n") ? value : `${value}\n`;
}

function exitCode(error: unknown): number {
  if (error instanceof CommanderError) return isDisplayExit(error) ? 0 : 2;
  if (!(error instanceof FaFaError)) return 1;
  if (error.code === "CHECK_FAILED" || error.code === "ASSET_INVALID" || error.code === "STALE_BUILD") {
    return 3;
  }
  if (error.code === "CREDENTIAL_MISSING") return 4;
  if (error.code === "WECHAT_API_ERROR" || error.code === "DELIVERY_FAILED") return 5;
  return 2;
}

function isDisplayExit(error: CommanderError): boolean {
  return error.code === "commander.helpDisplayed" || error.code === "commander.version";
}

function errorCode(error: unknown): string {
  if (error instanceof FaFaError) return error.code;
  if (error instanceof CommanderError) return "CLI_USAGE";
  return "INTERNAL_ERROR";
}

function emitDiagnostics(io: CliIo, diagnostics: Diagnostic[]): void {
  for (const diagnostic of diagnostics) {
    const position = diagnostic.location
      ? ` ${diagnostic.location.file}${diagnostic.location.line ? `:${diagnostic.location.line}` : ""}`
      : "";
    io.stderr(
      line(`${diagnostic.severity.toUpperCase()} ${diagnostic.code}${position}: ${diagnostic.message}`),
    );
  }
}

function success(io: CliIo, json: boolean, command: string, data: unknown, human: string): void {
  io.stdout(json ? line(JSON.stringify({ ok: true, command, data })) : line(human));
}

function failure(io: CliIo, json: boolean, error: unknown, code: number): void {
  const message = error instanceof Error ? error.message : String(error);
  if (json) {
    io.stdout(
      line(
        JSON.stringify({
          ok: false,
          error: {
            code: errorCode(error),
            message,
            exitCode: code,
            ...(error instanceof FaFaError && error.details ? { details: error.details } : {}),
          },
        }),
      ),
    );
  }
  if (!(error instanceof CommanderError && isDisplayExit(error))) {
    io.stderr(line(`${errorCode(error)}: ${message}`));
  }
}

async function withService<T>(
  startPath: string,
  home: string | undefined,
  callback: (service: FaFaService) => Promise<T>,
): Promise<T> {
  const { FaFaService } = await import("@fafa/application");
  const service = await FaFaService.open(startPath, home ? { home } : {});
  try {
    return await callback(service);
  } finally {
    service.close();
  }
}

async function buildInput(
  service: FaFaService,
  article: string,
  sourcePath: string | undefined,
  io: CliIo,
  locale: SupportedLocale,
): Promise<BuildResult> {
  if (article !== "-") return service.build(article);
  if (!sourcePath) {
    throw new FaFaError("CONFIG_INVALID", createTranslator(locale, cliMessages)("stdin.sourcePath"));
  }
  return service.buildSource(await io.readStdin(), sourcePath);
}

function assertValid(build: BuildResult, locale: SupportedLocale): void {
  if (hasErrors(build.artifact.diagnostics)) {
    throw new FaFaError("CHECK_FAILED", createTranslator(locale, cliMessages)("check.failed"), {
      diagnostics: build.artifact.diagnostics,
    });
  }
}

function safeFilename(value: string): string {
  return value.replaceAll(/[^a-zA-Z0-9._-]+/g, "-");
}

function supportedLocale(value: string | undefined, fallback: SupportedLocale): SupportedLocale {
  if (!value) return fallback;
  if (!/^(?:en|en[-_].*|zh|zh[-_].*)$/i.test(value.trim())) {
    const t = createTranslator(fallback, cliMessages);
    throw new FaFaError("CONFIG_INVALID", t("language.unsupported", { language: value }));
  }
  return normalizeLocale(value, fallback);
}

function languageFromArgv(argv: readonly string[]): string | undefined {
  const index = argv.findIndex((argument) => argument === "--language");
  if (index >= 0) return argv[index + 1];
  return argv.find((argument) => argument.startsWith("--language="))?.slice("--language=".length);
}

export function createCli(
  io: CliIo = defaultIo,
  initialLocale: SupportedLocale = localeFromEnvironment(process.env),
): Command {
  const t = createTranslator(initialLocale, cliMessages);
  const program = new Command();
  program
    .name("fafa")
    .description(t("app.description"))
    .version(cliManifest.version)
    .option("--json", t("option.json"))
    .option("--project <path>", t("option.project"))
    .option("--home <path>", t("option.home"))
    .option("--language <locale>", t("option.language"))
    .showHelpAfterError()
    .exitOverride()
    .configureOutput({
      writeOut: (message) => io.stdout(message),
      writeErr: (message) => io.stderr(message),
    });

  const globals = (): GlobalOptions => program.opts<GlobalOptions>();
  const locale = (): SupportedLocale => supportedLocale(globals().language, initialLocale);
  const translate = () => createTranslator(locale(), cliMessages);
  const json = (): boolean => Boolean(globals().json);
  const home = (): string => globals().home ?? getFaFaHome();
  const serviceStart = (input?: string): string => globals().project ?? input ?? process.cwd();

  program
    .command("init [directory]")
    .description(t("init.description"))
    .action(async (directory = ".") => {
      const project = await createProject(resolve(directory));
      success(
        io,
        json(),
        "init",
        { root: project.root, configPath: project.configPath },
        translate()("init.success", { root: project.root }),
      );
    });

  program
    .command("articles")
    .description(t("articles.description"))
    .action(async () => {
      const articles = await withService(serviceStart(), globals().home, (service) => service.listArticles());
      success(
        io,
        json(),
        "articles",
        { articles },
        translate()("articles.count", { count: articles.length }),
      );
      if (!json()) for (const article of articles) io.stdout(line(`- ${article.id}\t${article.path}`));
    });

  const theme = program.command("theme").description(t("theme.description"));
  theme
    .command("list")
    .description(t("theme.list.description"))
    .action(() => {
      const presets = listWechatThemePresets(locale());
      success(
        io,
        json(),
        "theme.list",
        { presets },
        translate()("theme.list.count", { count: presets.length }),
      );
      if (!json()) {
        for (const preset of presets) {
          io.stdout(line(`- ${preset.id}\t${preset.name}\t${preset.description}`));
        }
      }
    });

  const themeSet = theme.command("set").description(t("theme.set.description"));
  themeSet.option("--preset <id>", t("theme.set.preset")).option("--file <path>", t("theme.set.file"));
  themeSet.action(async () => {
    const options = themeSet.opts<{ preset?: string; file?: string }>();
    if (Boolean(options.preset) === Boolean(options.file)) {
      throw new FaFaError("CONFIG_INVALID", translate()("theme.set.choice"));
    }
    const project = await loadProject(serviceStart());
    if (options.preset && !listWechatThemePresets(locale()).some(({ id }) => id === options.preset)) {
      throw new FaFaError("CONFIG_INVALID", translate()("theme.set.unknown", { id: options.preset }));
    }
    const selected = await resolveWechatTheme(
      project.root,
      options.preset ?? (options.file as string),
      locale(),
    );
    const updated = await setProjectDefaultTheme(project.root, selected.reference);
    success(
      io,
      json(),
      "theme.set",
      {
        reference: selected.reference,
        source: selected.source,
        name: selected.name,
        configPath: updated.configPath,
      },
      translate()("theme.set.success", { reference: selected.reference }),
    );
  });

  const codeTheme = program.command("code-theme").description(t("codeTheme.description"));
  codeTheme
    .command("list")
    .description(t("codeTheme.list.description"))
    .action(() => {
      const presets = listCodeHighlightThemes(locale());
      success(
        io,
        json(),
        "code-theme.list",
        { presets },
        translate()("codeTheme.list.count", { count: presets.length }),
      );
      if (!json()) {
        for (const preset of presets) {
          io.stdout(line(`- ${preset.id}\t${preset.name}\t${preset.description}`));
        }
      }
    });

  const codeThemeSet = codeTheme
    .command("set")
    .description(t("codeTheme.set.description"))
    .requiredOption("--preset <id>", t("codeTheme.set.preset"));
  codeThemeSet.action(async () => {
    const { preset } = codeThemeSet.opts<{ preset: string }>();
    const selected = resolveCodeHighlightTheme(preset, locale());
    const project = await loadProject(serviceStart());
    const updated = await setProjectDefaultCodeTheme(project.root, selected.id);
    success(
      io,
      json(),
      "code-theme.set",
      {
        reference: selected.id,
        name: selected.name,
        configPath: updated.configPath,
      },
      translate()("codeTheme.set.success", { reference: selected.id }),
    );
  });

  const imageCaption = program.command("image-caption").description(t("caption.description"));
  imageCaption
    .command("list")
    .description(t("caption.list.description"))
    .action(() => {
      const modes = listImageCaptionModes(locale());
      success(
        io,
        json(),
        "image-caption.list",
        { modes },
        translate()("caption.list.count", { count: modes.length }),
      );
      if (!json()) {
        for (const mode of modes) {
          io.stdout(line(`- ${mode.id}\t${mode.name}\t${mode.description}`));
        }
      }
    });

  const imageCaptionSet = imageCaption
    .command("set")
    .description(t("caption.set.description"))
    .requiredOption("--mode <id>", t("caption.set.mode"));
  imageCaptionSet.action(async () => {
    const { mode } = imageCaptionSet.opts<{ mode: string }>();
    const selected = resolveImageCaptionMode(mode);
    const project = await loadProject(serviceStart());
    const updated = await setProjectDefaultImageCaption(project.root, selected);
    const summary = listImageCaptionModes(locale()).find(({ id }) => id === selected);
    success(
      io,
      json(),
      "image-caption.set",
      {
        reference: selected,
        name: summary?.name ?? selected,
        configPath: updated.configPath,
      },
      translate()("caption.set.success", { reference: selected }),
    );
  });

  const check = program.command("check <article>").description(t("check.description"));
  check.option("--source-path <path>", t("sourcePath.description"));
  check.action(async (article: string) => {
    const options = check.opts<{ sourcePath?: string }>();
    const start = serviceStart(article === "-" ? options.sourcePath : article);
    await withService(start, globals().home, async (service) => {
      const build = await buildInput(service, article, options.sourcePath, io, locale());
      emitDiagnostics(io, build.artifact.diagnostics);
      assertValid(build, locale());
      success(
        io,
        json(),
        "check",
        {
          articleId: build.artifact.articleId,
          buildHash: build.artifact.buildHash,
          diagnostics: build.artifact.diagnostics,
        },
        translate()("check.success", { articleId: build.artifact.articleId }),
      );
    });
  });

  const render = program.command("render <article>").description(t("render.description"));
  render
    .option("--source-path <path>", t("sourcePath.description"))
    .option("--out <path>", t("render.output"));
  render.action(async (article: string) => {
    const options = render.opts<{ sourcePath?: string; out?: string }>();
    const start = serviceStart(article === "-" ? options.sourcePath : article);
    await withService(start, globals().home, async (service) => {
      const build = await buildInput(service, article, options.sourcePath, io, locale());
      emitDiagnostics(io, build.artifact.diagnostics);
      assertValid(build, locale());
      const output = options.out
        ? resolve(options.out)
        : join(build.project.root, ".fafa", "previews", `${safeFilename(build.artifact.articleId)}.html`);
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, build.previewHtml, "utf8");
      success(
        io,
        json(),
        "render",
        {
          articleId: build.artifact.articleId,
          buildHash: build.artifact.buildHash,
          output,
          diagnostics: build.artifact.diagnostics,
        },
        translate()("render.success", { output }),
      );
    });
  });

  const draft = program.command("draft").description(t("draft.description"));
  const push = draft.command("push <article>").description(t("draft.push.description"));
  push.option("--account <id>", t("draft.account")).option("--dry-run", t("draft.dryRun"));
  push.action(async (article: string) => {
    const options = push.opts<{ account?: string; dryRun?: boolean }>();
    await withService(serviceStart(article), globals().home, async (service) => {
      if (options.dryRun) {
        const plan = await service.planDraftPush(article, options.account);
        emitDiagnostics(io, plan.diagnostics);
        if (hasErrors(plan.diagnostics)) {
          throw new FaFaError("CHECK_FAILED", translate()("draft.planFailed"), {
            diagnostics: plan.diagnostics,
          });
        }
        success(
          io,
          json(),
          "draft.push.dry-run",
          plan,
          translate()("draft.planSuccess", {
            action: plan.action,
            uploads: plan.uploads,
            reused: plan.reusedUploads,
          }),
        );
        return;
      }
      const receipt = await service.pushDraft(article, options.account);
      success(
        io,
        json(),
        "draft.push",
        receipt,
        translate()("draft.pushSuccess", {
          action: receipt.action === "created" ? translate()("draft.created") : translate()("draft.updated"),
          mediaId: receipt.mediaId,
        }),
      );
    });
  });

  const operations = program.command("operations").description(t("operations.description"));
  operations.option("--limit <number>", t("operations.limit"), "50");
  operations.action(async () => {
    const options = operations.opts<{ limit: string }>();
    const limit = Number.parseInt(options.limit, 10);
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw new FaFaError("CONFIG_INVALID", translate()("operations.limitError"));
    }
    const records = await withService(serviceStart(), globals().home, async (service) =>
      service.state.listOperations(limit),
    );
    success(
      io,
      json(),
      "operations",
      { operations: records },
      translate()("operations.count", { count: records.length }),
    );
    if (!json())
      for (const record of records) io.stdout(line(`- ${record.status}\t${record.type}\t${record.id}`));
  });

  const account = program.command("account").description(t("account.description"));
  const accountAdd = account.command("add").description(t("account.add.description"));
  accountAdd
    .requiredOption("--id <id>", t("account.id"))
    .requiredOption("--name <name>", t("account.name"))
    .requiredOption("--app-id <id>", t("account.appId"))
    .option("--test", t("account.test"))
    .option("--app-secret-env <name>", t("account.secretEnv"));
  accountAdd.action(async () => {
    const options = accountAdd.opts<{
      id: string;
      name: string;
      appId: string;
      test?: boolean;
      appSecretEnv?: string;
    }>();
    const secret = options.appSecretEnv ? process.env[options.appSecretEnv] : undefined;
    if (options.appSecretEnv && !secret) {
      throw new FaFaError(
        "CREDENTIAL_MISSING",
        translate()("account.emptyEnv", { name: options.appSecretEnv }),
      );
    }
    const config = await upsertAccount(
      {
        id: options.id,
        platform: "wechat",
        name: options.name,
        appId: options.appId,
        ...(secret ? { appSecret: secret } : {}),
        test: Boolean(options.test),
      },
      home(),
    );
    const publicConfig = toPublicUserConfig(config);
    success(
      io,
      json(),
      "account.add",
      { account: publicConfig.accounts.find((candidate) => candidate.id === options.id) },
      translate()("account.saved", { id: options.id }),
    );
  });

  account
    .command("list")
    .description(t("account.list.description"))
    .action(async () => {
      const config = await loadUserConfig(home());
      const publicConfig = toPublicUserConfig(config);
      success(
        io,
        json(),
        "account.list",
        publicConfig,
        translate()("account.count", { count: publicConfig.accounts.length }),
      );
      if (!json())
        for (const item of publicConfig.accounts)
          io.stdout(line(`- ${item.id}\t${item.name}\t${item.appId}`));
    });

  account
    .command("remove <id>")
    .description(t("account.remove.description"))
    .action(async (id: string) => {
      await removeAccount(id, home());
      success(io, json(), "account.remove", { id }, translate()("account.removed", { id }));
    });

  account
    .command("probe <id>")
    .description(t("account.probe.description"))
    .action(async (id: string) => {
      const credential = await resolveWechatCredential(id, home());
      const result = await createDefaultWechatClient(home()).probeDraftCapability(credential);
      success(
        io,
        json(),
        "account.probe",
        { accountId: id, ...result },
        translate()("account.available", { id }),
      );
    });

  return program;
}

export async function runCli(argv = process.argv, io: CliIo = defaultIo): Promise<number> {
  const json = argv.includes("--json");
  const environmentLocale = localeFromEnvironment(process.env);
  try {
    const locale = supportedLocale(languageFromArgv(argv), environmentLocale);
    await createCli(io, locale).parseAsync(argv, { from: "node" });
    return 0;
  } catch (error) {
    const code = exitCode(error);
    failure(io, json, error, code);
    return code;
  }
}
