import { execFile, spawn } from "node:child_process";
import { access } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  CONFIG_FILENAME,
  findProjectRoot,
  getFaFaHome,
  loadProject,
  registerLibrary,
  resolveArticleSource,
} from "@fafa/config";
import { FaFaError } from "@fafa/domain";
import {
  DEFAULT_WEB_PORT,
  type WorkbenchInspectorTab,
  buildWorkbenchUrl,
  getUserServiceStatus,
  installUserService,
  probeRunningDaemon,
  readServiceLogs,
  restartUserService,
  startUserService,
  startWebWorkbenchServer,
  stopUserService,
  uninstallUserService,
} from "@fafa/web-server";
import type { Command } from "commander";
import cliManifest from "../../package.json" with { type: "json" };
import type { CliCommandDependencies, CliContext } from "../context.js";
import { line, success } from "../io.js";

const execFileAsync = promisify(execFile);

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function isBuiltWebDistDir(candidate: string): Promise<boolean> {
  return (await fileExists(join(candidate, "index.html"))) && (await fileExists(join(candidate, "assets")));
}

export async function resolveWebDistDir(explicit?: string): Promise<string | undefined> {
  if (explicit) {
    const resolved = resolve(explicit);
    if (await fileExists(join(resolved, "index.html"))) return resolved;
  }
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(moduleDir, "../web"),
    resolve(moduleDir, "../../web/dist"),
    resolve(moduleDir, "../../../web/dist"),
  ];
  for (const candidate of candidates) {
    if (await isBuiltWebDistDir(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

async function resolveCliEntryScript(): Promise<string | undefined> {
  const argvEntry = process.argv[1];
  if (argvEntry && /\.(?:[cm]?js|ts)$/i.test(argvEntry) && (await fileExists(argvEntry))) {
    return resolve(argvEntry);
  }
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(moduleDir, "bin.js"),
    resolve(moduleDir, "../../dist/bin.js"),
    resolve(moduleDir, "../bin.ts"),
  ];
  for (const candidate of candidates) {
    if (await fileExists(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

async function defaultStartDetachedDaemon(options: {
  home: string;
  port: number;
}): Promise<{ running: boolean; url?: string; port?: number; pid?: number }> {
  const entryScript = await resolveCliEntryScript();
  if (!entryScript) {
    return { running: false };
  }
  const runtimeArgs = entryScript.endsWith(".ts") ? [...process.execArgv] : [];
  const child = spawn(
    process.execPath,
    [
      ...runtimeArgs,
      entryScript,
      "ui",
      "--foreground",
      "--no-open",
      "--port",
      String(options.port),
      "--home",
      options.home,
    ],
    {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: process.env,
    },
  );
  let exited = false;
  child.once("exit", () => {
    exited = true;
  });
  child.unref();

  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    const probed = await probeRunningDaemon(options.home);
    if (probed.running && probed.url && probed.state) {
      return {
        running: true,
        url: probed.url,
        port: probed.state.port,
        pid: probed.state.pid,
      };
    }
    if (exited) break;
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  return { running: false };
}

async function defaultOpenBrowser(url: string): Promise<void> {
  try {
    if (process.platform === "darwin") {
      await execFileAsync("open", [url]);
      return;
    }
    if (process.platform === "win32") {
      await execFileAsync("cmd", ["/c", "start", "", url]);
      return;
    }
    await execFileAsync("xdg-open", [url]);
  } catch {
    // Opening a browser is best-effort; URL is always printed to stdout.
  }
}

function parsePortOption(raw: string | undefined, errorMessage: string): number {
  if (raw === undefined) return DEFAULT_WEB_PORT;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
    throw new FaFaError("CONFIG_INVALID", errorMessage);
  }
  return parsed;
}

function parseTabOption(
  raw: string | undefined,
  formatError: (tab: string) => string,
): WorkbenchInspectorTab | undefined {
  if (raw === undefined) return undefined;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "style" || normalized === "deliver") {
    return normalized;
  }
  throw new FaFaError("CONFIG_INVALID", formatError(raw));
}

async function resolveUiTarget(input: {
  directory?: string | undefined;
  projectFlag?: string | undefined;
  article?: string | undefined;
  initialize: boolean;
  home: string;
}): Promise<{ libraryId?: string; articlePath?: string }> {
  const articleInput = input.article?.trim();
  const explicitProject = input.directory ?? input.projectFlag;
  let targetRoot: string | undefined;

  if (explicitProject) {
    targetRoot = resolve(explicitProject);
  } else if (articleInput) {
    const articleAbsolute = resolve(articleInput);
    targetRoot = await findProjectRoot(dirname(articleAbsolute));
  }

  if (!targetRoot) {
    return {};
  }

  const hasConfig = await fileExists(join(targetRoot, CONFIG_FILENAME));
  if (!hasConfig && !input.initialize) {
    throw new FaFaError(
      "PROJECT_NOT_FOUND",
      `No ${CONFIG_FILENAME} found in ${targetRoot}. Pass --init or initialize inside the Web Workbench.`,
    );
  }

  const registered = await registerLibrary({ root: targetRoot, initialize: input.initialize }, input.home);
  let articlePath: string | undefined;
  if (articleInput) {
    const project = await loadProject(registered.library.root);
    const source = await resolveArticleSource(project, articleInput);
    articlePath = source.inputPath;
  }

  return {
    libraryId: registered.library.id,
    ...(articlePath ? { articlePath } : {}),
  };
}

export function registerWorkbenchCommands(
  program: Command,
  context: CliContext,
  dependencies: CliCommandDependencies = {},
): void {
  const t = context.translate();
  const openBrowser = dependencies.openBrowser ?? defaultOpenBrowser;

  program
    .command("ui [directory]")
    .alias("serve")
    .description(t("ui.description"))
    .option("--port <number>", t("ui.port"))
    .option("--article <path>", t("ui.article"))
    .option("--tab <tab>", t("ui.tab"))
    .option("--print-url", t("ui.printUrl"))
    .option("--no-open", t("ui.noOpen"))
    .option("--foreground", t("ui.foreground"))
    .option("--init", t("ui.init"))
    .action(
      async (
        directory: string | undefined,
        options: {
          port?: string;
          article?: string;
          tab?: string;
          printUrl?: boolean;
          open?: boolean;
          foreground?: boolean;
          init?: boolean;
        },
      ) => {
        const currentT = context.translate();
        const home = context.home();
        const port = parsePortOption(options.port, currentT("ui.portError"));
        const tab = parseTabOption(options.tab, (value) => currentT("ui.tabError", { tab: value }));
        const printUrl = Boolean(options.printUrl);
        if (printUrl && options.foreground) {
          throw new FaFaError("CONFIG_INVALID", currentT("ui.printUrlForegroundError"));
        }

        const target = await resolveUiTarget({
          directory,
          projectFlag: context.globals().project,
          article: options.article,
          initialize: Boolean(options.init),
          home,
        });
        if (tab && !target.libraryId) {
          throw new FaFaError("CONFIG_INVALID", currentT("ui.tabRequiresProject"));
        }

        const urlTarget = {
          ...(target.libraryId ? { libraryId: target.libraryId } : {}),
          ...(target.articlePath ? { articlePath: target.articlePath } : {}),
          ...(tab ? { tab } : {}),
        };
        const targetFields = {
          ...(target.libraryId ? { libraryId: target.libraryId } : {}),
          ...(target.articlePath ? { articlePath: target.articlePath } : {}),
          ...(tab ? { tab } : {}),
        };
        const shouldOpen = !printUrl && options.open !== false;

        if (!options.foreground) {
          const running = await probeRunningDaemon(home);
          if (running.running && running.url && running.state) {
            const launchUrl = buildWorkbenchUrl(running.url, urlTarget);
            if (shouldOpen) {
              await openBrowser(launchUrl);
            }
            success(
              context.io,
              context.json(),
              "ui",
              {
                mode: "reused",
                running: true,
                url: running.url,
                launchUrl,
                port: running.state.port,
                pid: running.state.pid,
                ...targetFields,
              },
              printUrl ? launchUrl : currentT("ui.reused", { url: launchUrl }),
            );
            return;
          }

          if (printUrl) {
            let started:
              | { mode: "started-service" | "started-background"; url: string; port: number; pid: number }
              | undefined;

            const isDefaultHome = resolve(home) === resolve(getFaFaHome());
            if (isDefaultHome && options.port === undefined && !dependencies.startDetachedDaemon) {
              const serviceStatus = await getUserServiceStatus({ home });
              if (serviceStatus.installed) {
                try {
                  const startedStatus = await startUserService({
                    home,
                    ...(dependencies.serviceRunner ? { runner: dependencies.serviceRunner } : {}),
                  });
                  if (startedStatus.running && startedStatus.pid !== null) {
                    started = {
                      mode: "started-service",
                      url: startedStatus.url,
                      port: startedStatus.port,
                      pid: startedStatus.pid,
                    };
                  }
                } catch {
                  // Fall back to starting a detached background daemon below.
                }
              }
            }

            if (!started) {
              const startDetached = dependencies.startDetachedDaemon ?? defaultStartDetachedDaemon;
              const detached = await startDetached({ home, port });
              if (
                detached.running &&
                detached.url &&
                detached.port !== undefined &&
                detached.pid !== undefined
              ) {
                started = {
                  mode: "started-background",
                  url: detached.url,
                  port: detached.port,
                  pid: detached.pid,
                };
              }
            }

            if (!started) {
              throw new Error(currentT("ui.startDaemonFailed"));
            }

            const launchUrl = buildWorkbenchUrl(started.url, urlTarget);
            success(
              context.io,
              context.json(),
              "ui",
              {
                mode: started.mode,
                running: true,
                url: started.url,
                launchUrl,
                port: started.port,
                pid: started.pid,
                ...targetFields,
              },
              launchUrl,
            );
            return;
          }
        }

        const webDistDir = await resolveWebDistDir(dependencies.webDistDir);
        const server = await startWebWorkbenchServer({
          home,
          port,
          ...(webDistDir ? { webDistDir } : {}),
          appVersion: cliManifest.version,
          writeDaemonState: true,
        });

        const launchUrl = server.issueLaunchUrl(urlTarget);
        success(
          context.io,
          context.json(),
          "ui",
          {
            mode: "foreground",
            running: true,
            url: server.url,
            launchUrl,
            port: server.port,
            pid: process.pid,
            ...targetFields,
          },
          currentT("ui.started", { url: server.url }),
        );
        if (!context.json()) {
          context.io.stdout(line(currentT("ui.launchHint", { url: launchUrl })));
        }
        if (shouldOpen) {
          await openBrowser(launchUrl);
        }

        await new Promise<void>((resolveStop) => {
          const shutdown = () => {
            process.off("SIGINT", shutdown);
            process.off("SIGTERM", shutdown);
            void server.close().finally(() => resolveStop());
          };
          process.on("SIGINT", shutdown);
          process.on("SIGTERM", shutdown);
        });
      },
    );

  const serviceCmd = program.command("service").description(t("service.description"));

  serviceCmd
    .command("install")
    .description(t("service.install.description"))
    .option("--port <number>", t("ui.port"))
    .action(async (options: { port?: string }) => {
      const currentT = context.translate();
      const home = context.home();
      const port = parsePortOption(options.port, currentT("ui.portError"));
      const status = await installUserService({
        home,
        port,
        ...(dependencies.serviceRunner ? { runner: dependencies.serviceRunner } : {}),
      });
      success(
        context.io,
        context.json(),
        "service install",
        status,
        currentT("service.install.success", { url: status.url }),
      );
    });

  serviceCmd
    .command("uninstall")
    .description(t("service.uninstall.description"))
    .action(async () => {
      const currentT = context.translate();
      const status = await uninstallUserService({
        home: context.home(),
        ...(dependencies.serviceRunner ? { runner: dependencies.serviceRunner } : {}),
      });
      success(context.io, context.json(), "service uninstall", status, currentT("service.uninstall.success"));
    });

  serviceCmd
    .command("status")
    .description(t("service.status.description"))
    .action(async () => {
      const currentT = context.translate();
      const home = context.home();
      const status = await getUserServiceStatus({ home });
      const summary = status.running
        ? currentT("service.status.running", { url: status.url, pid: status.pid ?? 0 })
        : status.installed
          ? currentT("service.status.stopped", { url: status.url })
          : currentT("service.status.notInstalled");
      success(context.io, context.json(), "service status", status, summary);
      if (!context.json()) {
        context.io.stdout(line(`  service: ${status.serviceFile}`));
        context.io.stdout(line(`  log:     ${status.logPath}`));
      }
    });

  serviceCmd
    .command("start")
    .description(t("service.start.description"))
    .action(async () => {
      const currentT = context.translate();
      const status = await startUserService({
        home: context.home(),
        ...(dependencies.serviceRunner ? { runner: dependencies.serviceRunner } : {}),
      });
      success(
        context.io,
        context.json(),
        "service start",
        status,
        currentT("service.start.success", { url: status.url }),
      );
    });

  serviceCmd
    .command("stop")
    .description(t("service.stop.description"))
    .action(async () => {
      const currentT = context.translate();
      const status = await stopUserService({
        home: context.home(),
        ...(dependencies.serviceRunner ? { runner: dependencies.serviceRunner } : {}),
      });
      success(context.io, context.json(), "service stop", status, currentT("service.stop.success"));
    });

  serviceCmd
    .command("restart")
    .description(t("service.restart.description"))
    .action(async () => {
      const currentT = context.translate();
      const status = await restartUserService({
        home: context.home(),
        ...(dependencies.serviceRunner ? { runner: dependencies.serviceRunner } : {}),
      });
      success(
        context.io,
        context.json(),
        "service restart",
        status,
        currentT("service.restart.success", { url: status.url }),
      );
    });

  serviceCmd
    .command("logs")
    .description(t("service.logs.description"))
    .option("--lines <number>", t("service.logs.lines"), "80")
    .action(async (options: { lines?: string }) => {
      const currentT = context.translate();
      const linesCount = Number(options.lines ?? "80");
      const result = await readServiceLogs({
        home: context.home(),
        lines: Number.isFinite(linesCount) ? linesCount : 80,
      });
      if (context.json()) {
        success(context.io, true, "service logs", result, "");
        return;
      }
      if (result.lines.length === 0) {
        context.io.stdout(line(currentT("service.logs.empty", { path: result.logPath })));
        return;
      }
      for (const entry of result.lines) {
        context.io.stdout(line(entry));
      }
    });
}
