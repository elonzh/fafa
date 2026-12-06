import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { CONFIG_FILENAME, registerLibrary } from "@fafa/config";
import { FaFaError } from "@fafa/domain";
import {
  CSRF_HEADER_NAME,
  CSRF_HEADER_VALUE,
  DEFAULT_WEB_PORT,
  getUserServiceStatus,
  installUserService,
  loadOrCreateDaemonSecret,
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

async function requestDaemonTicket(daemonUrl: string, home: string): Promise<string | null> {
  try {
    const secret = await loadOrCreateDaemonSecret(home);
    const response = await fetch(`${daemonUrl}/api/auth/ticket`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${secret}`,
        [CSRF_HEADER_NAME]: CSRF_HEADER_VALUE,
      },
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { ok?: boolean; data?: { ticket?: string } };
    return payload.ok && typeof payload.data?.ticket === "string" ? payload.data.ticket : null;
  } catch {
    return null;
  }
}

async function resolveOptionalLibraryId(
  directory: string | undefined,
  projectFlag: string | undefined,
  initialize: boolean,
  home: string,
): Promise<string | undefined> {
  const candidate = directory ?? projectFlag;
  if (!candidate) return undefined;
  const target = resolve(candidate);
  const hasConfig = await fileExists(join(target, CONFIG_FILENAME));
  if (!hasConfig && !initialize) {
    throw new FaFaError(
      "PROJECT_NOT_FOUND",
      `No ${CONFIG_FILENAME} found in ${target}. Pass --init or initialize inside the Web Workbench.`,
    );
  }
  const registered = await registerLibrary({ root: target, initialize }, home);
  return registered.library.id;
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
    .option("--no-open", t("ui.noOpen"))
    .option("--foreground", t("ui.foreground"))
    .option("--init", t("ui.init"))
    .action(
      async (
        directory: string | undefined,
        options: { port?: string; open?: boolean; foreground?: boolean; init?: boolean },
      ) => {
        const currentT = context.translate();
        const home = context.home();
        const port = parsePortOption(options.port, currentT("ui.portError"));
        const shouldOpen = options.open !== false;
        const libraryId = await resolveOptionalLibraryId(
          directory,
          context.globals().project,
          Boolean(options.init),
          home,
        );
        const libraryRoute = libraryId ? `/libraries/${encodeURIComponent(libraryId)}` : "/";

        if (!options.foreground) {
          const running = await probeRunningDaemon(home);
          if (running.running && running.url && running.state) {
            const ticket = await requestDaemonTicket(running.url, home);
            const launchUrl = ticket
              ? `${running.url}/auth/exchange?ticket=${encodeURIComponent(ticket)}&next=${encodeURIComponent(libraryRoute)}`
              : `${running.url}${libraryRoute}`;
            if (shouldOpen) {
              await openBrowser(launchUrl);
            }
            success(
              context.io,
              context.json(),
              "ui",
              {
                mode: "reused",
                url: running.url,
                launchUrl,
                port: running.state.port,
                pid: running.state.pid,
                ...(libraryId ? { libraryId } : {}),
              },
              currentT("ui.reused", { url: launchUrl }),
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

        const launchUrl = server.issueLaunchUrl(libraryId);
        success(
          context.io,
          context.json(),
          "ui",
          {
            mode: "foreground",
            url: server.url,
            launchUrl,
            port: server.port,
            pid: process.pid,
            ...(libraryId ? { libraryId } : {}),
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
