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
  setProjectDefaultTheme,
  toPublicUserConfig,
  upsertAccount,
} from "@fafa/config";
import { type Diagnostic, FaFaError, hasErrors } from "@fafa/domain";
import {
  listCodeHighlightThemes,
  listWechatThemePresets,
  resolveCodeHighlightTheme,
  resolveWechatTheme,
} from "@fafa/renderer-wechat";
import { createDefaultWechatClient } from "@fafa/wechat-adapter";
import { Command, CommanderError } from "commander";

export interface CliIo {
  stdout(message: string): void;
  stderr(message: string): void;
  readStdin(): Promise<string>;
}

interface GlobalOptions {
  json?: boolean;
  project?: string;
  home?: string;
}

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
): Promise<BuildResult> {
  if (article !== "-") return service.build(article);
  if (!sourcePath) {
    throw new FaFaError("CONFIG_INVALID", "Reading Markdown from stdin requires --source-path");
  }
  return service.buildSource(await io.readStdin(), sourcePath);
}

function assertValid(build: BuildResult): void {
  if (hasErrors(build.artifact.diagnostics)) {
    throw new FaFaError("CHECK_FAILED", "Article failed validation", {
      diagnostics: build.artifact.diagnostics,
    });
  }
}

function safeFilename(value: string): string {
  return value.replaceAll(/[^a-zA-Z0-9._-]+/g, "-");
}

export function createCli(io: CliIo = defaultIo): Command {
  const program = new Command();
  program
    .name("fafa")
    .description("FaFa local-first content rendering and platform draft delivery")
    .version("0.1.0")
    .option("--json", "write a stable JSON result to stdout")
    .option("--project <path>", "project path (defaults to the current directory)")
    .option("--home <path>", "user configuration directory (or use FAFA_HOME)")
    .showHelpAfterError()
    .exitOverride()
    .configureOutput({
      writeOut: (message) => io.stdout(message),
      writeErr: (message) => io.stderr(message),
    });

  const globals = (): GlobalOptions => program.opts<GlobalOptions>();
  const json = (): boolean => Boolean(globals().json);
  const home = (): string => globals().home ?? getFaFaHome();
  const serviceStart = (input?: string): string => globals().project ?? input ?? process.cwd();

  program
    .command("init [directory]")
    .description("create a fafa project")
    .action(async (directory = ".") => {
      const project = await createProject(resolve(directory));
      success(
        io,
        json(),
        "init",
        { root: project.root, configPath: project.configPath },
        `Created ${project.root}`,
      );
    });

  program
    .command("articles")
    .description("list local source articles")
    .action(async () => {
      const articles = await withService(serviceStart(), globals().home, (service) => service.listArticles());
      success(io, json(), "articles", { articles }, `${articles.length} article(s)`);
      if (!json()) for (const article of articles) io.stdout(line(`- ${article.id}\t${article.path}`));
    });

  const theme = program.command("theme").description("manage WeChat CSS themes");
  theme
    .command("list")
    .description("list built-in themes")
    .action(() => {
      const presets = listWechatThemePresets();
      success(io, json(), "theme.list", { presets }, `${presets.length} built-in theme(s)`);
      if (!json()) {
        for (const preset of presets) {
          io.stdout(line(`- ${preset.id}\t${preset.name}\t${preset.description}`));
        }
      }
    });

  const themeSet = theme.command("set").description("set the project default theme");
  themeSet
    .option("--preset <id>", "built-in theme id")
    .option("--file <path>", "project-local CSS theme file");
  themeSet.action(async () => {
    const options = themeSet.opts<{ preset?: string; file?: string }>();
    if (Boolean(options.preset) === Boolean(options.file)) {
      throw new FaFaError("CONFIG_INVALID", "Specify exactly one of --preset or --file");
    }
    const project = await loadProject(serviceStart());
    if (options.preset && !listWechatThemePresets().some(({ id }) => id === options.preset)) {
      throw new FaFaError("CONFIG_INVALID", `Unknown built-in WeChat theme: ${options.preset}`);
    }
    const selected = await resolveWechatTheme(project.root, options.preset ?? (options.file as string));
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
      `Set project theme to ${selected.reference}`,
    );
  });

  const codeTheme = program.command("code-theme").description("manage Shiki code themes");
  codeTheme
    .command("list")
    .description("list built-in Shiki code themes")
    .action(() => {
      const presets = listCodeHighlightThemes();
      success(io, json(), "code-theme.list", { presets }, `${presets.length} Shiki code theme(s)`);
      if (!json()) {
        for (const preset of presets) {
          io.stdout(line(`- ${preset.id}\t${preset.name}\t${preset.description}`));
        }
      }
    });

  const codeThemeSet = codeTheme
    .command("set")
    .description("set the project default Shiki code theme")
    .requiredOption("--preset <id>", "built-in Shiki code theme id");
  codeThemeSet.action(async () => {
    const { preset } = codeThemeSet.opts<{ preset: string }>();
    const selected = resolveCodeHighlightTheme(preset);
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
      `Set project code theme to ${selected.id}`,
    );
  });

  const check = program.command("check <article>").description("validate an article without network access");
  check.option("--source-path <path>", "existing note identity and asset base for stdin");
  check.action(async (article: string) => {
    const options = check.opts<{ sourcePath?: string }>();
    const start = serviceStart(article === "-" ? options.sourcePath : article);
    await withService(start, globals().home, async (service) => {
      const build = await buildInput(service, article, options.sourcePath, io);
      emitDiagnostics(io, build.artifact.diagnostics);
      assertValid(build);
      success(
        io,
        json(),
        "check",
        {
          articleId: build.artifact.articleId,
          buildHash: build.artifact.buildHash,
          diagnostics: build.artifact.diagnostics,
        },
        `Check passed: ${build.artifact.articleId}`,
      );
    });
  });

  const render = program.command("render <article>").description("render an offline WeChat preview");
  render
    .option("--source-path <path>", "existing note identity and asset base for stdin")
    .option("--out <path>", "preview output path");
  render.action(async (article: string) => {
    const options = render.opts<{ sourcePath?: string; out?: string }>();
    const start = serviceStart(article === "-" ? options.sourcePath : article);
    await withService(start, globals().home, async (service) => {
      const build = await buildInput(service, article, options.sourcePath, io);
      emitDiagnostics(io, build.artifact.diagnostics);
      assertValid(build);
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
        `Rendered ${output}`,
      );
    });
  });

  const draft = program.command("draft").description("manage platform drafts");
  const push = draft.command("push <article>").description("create or update a WeChat draft");
  push.option("--account <id>", "target WeChat account").option("--dry-run", "plan without remote calls");
  push.action(async (article: string) => {
    const options = push.opts<{ account?: string; dryRun?: boolean }>();
    await withService(serviceStart(article), globals().home, async (service) => {
      if (options.dryRun) {
        const plan = await service.planDraftPush(article, options.account);
        emitDiagnostics(io, plan.diagnostics);
        if (hasErrors(plan.diagnostics)) {
          throw new FaFaError("CHECK_FAILED", "Draft plan failed validation", {
            diagnostics: plan.diagnostics,
          });
        }
        success(
          io,
          json(),
          "draft.push.dry-run",
          plan,
          `Dry run: ${plan.action} draft, upload ${plan.uploads}, reuse ${plan.reusedUploads}`,
        );
        return;
      }
      const receipt = await service.pushDraft(article, options.account);
      success(
        io,
        json(),
        "draft.push",
        receipt,
        `${receipt.action === "created" ? "Created" : "Updated"} WeChat draft ${receipt.mediaId}`,
      );
    });
  });

  const operations = program.command("operations").description("list recent local operations");
  operations.option("--limit <number>", "maximum records", "50");
  operations.action(async () => {
    const options = operations.opts<{ limit: string }>();
    const limit = Number.parseInt(options.limit, 10);
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw new FaFaError("CONFIG_INVALID", "--limit must be an integer from 1 to 500");
    }
    const records = await withService(serviceStart(), globals().home, async (service) =>
      service.state.listOperations(limit),
    );
    success(io, json(), "operations", { operations: records }, `${records.length} operation(s)`);
    if (!json())
      for (const record of records) io.stdout(line(`- ${record.status}\t${record.type}\t${record.id}`));
  });

  const account = program.command("account").description("manage WeChat accounts and credentials");
  const accountAdd = account.command("add").description("add or update an account");
  accountAdd
    .requiredOption("--id <id>", "stable local account id")
    .requiredOption("--name <name>", "display name")
    .requiredOption("--app-id <id>", "WeChat AppID")
    .option("--test", "mark as a test account")
    .option(
      "--app-secret-env <name>",
      "read AppSecret from this environment variable and store it in config",
    );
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
      throw new FaFaError("CREDENTIAL_MISSING", `Environment variable ${options.appSecretEnv} is empty`);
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
      `Saved account ${options.id}`,
    );
  });

  account
    .command("list")
    .description("list configured accounts (never prints secrets)")
    .action(async () => {
      const config = await loadUserConfig(home());
      const publicConfig = toPublicUserConfig(config);
      success(io, json(), "account.list", publicConfig, `${publicConfig.accounts.length} account(s)`);
      if (!json())
        for (const item of publicConfig.accounts)
          io.stdout(line(`- ${item.id}\t${item.name}\t${item.appId}`));
    });

  account
    .command("remove <id>")
    .description("remove an account and its stored credential")
    .action(async (id: string) => {
      await removeAccount(id, home());
      success(io, json(), "account.remove", { id }, `Removed account ${id}`);
    });

  account
    .command("probe <id>")
    .description("verify token and draft API capability without changing drafts")
    .action(async (id: string) => {
      const credential = await resolveWechatCredential(id, home());
      const result = await createDefaultWechatClient(home()).probeDraftCapability(credential);
      success(
        io,
        json(),
        "account.probe",
        { accountId: id, ...result },
        `Account ${id} draft API is available`,
      );
    });

  return program;
}

export async function runCli(argv = process.argv, io: CliIo = defaultIo): Promise<number> {
  const json = argv.includes("--json");
  try {
    await createCli(io).parseAsync(argv, { from: "node" });
    return 0;
  } catch (error) {
    const code = exitCode(error);
    failure(io, json, error, code);
    return code;
  }
}
