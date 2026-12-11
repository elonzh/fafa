import { execFile } from "node:child_process";
import { access, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { getFaFaHome } from "@fafa/config";
import { FaFaError } from "@fafa/domain";
import { DEFAULT_WEB_HOST, DEFAULT_WEB_PORT } from "./constants.js";
import { clearDaemonState, probeRunningDaemon, readDaemonState } from "./daemon.js";
import type { DaemonStateRecord } from "./types.js";

const execFileAsync = promisify(execFile);

export const MACOS_LAUNCHD_LABEL = "io.elonzh.fafa";
export const LINUX_SYSTEMD_UNIT = "fafa.service";
export const WINDOWS_TASK_NAME = "FaFaWorkbench";

export type ServiceCommandRunner = (
  command: string,
  args: string[],
) => Promise<{ stdout: string; stderr: string; exitCode: number }>;

const defaultRunner: ServiceCommandRunner = async (command, args) => {
  try {
    const result = await execFileAsync(command, args, { encoding: "utf8" });
    return { stdout: result.stdout ?? "", stderr: result.stderr ?? "", exitCode: 0 };
  } catch (error) {
    const execErr = error as NodeJS.ErrnoException & {
      stdout?: string;
      stderr?: string;
      code?: string | number;
    };
    return {
      stdout: execErr.stdout ?? "",
      stderr: execErr.stderr ?? (error instanceof Error ? error.message : String(error)),
      exitCode: typeof execErr.code === "number" ? execErr.code : 1,
    };
  }
};

export interface ServiceManagerOptions {
  home?: string;
  port?: number;
  nodePath?: string;
  cliScript?: string;
  platform?: NodeJS.Platform;
  userHome?: string;
  uid?: number;
  pathEnv?: string;
  runner?: ServiceCommandRunner;
}

export interface ServiceStatusResult {
  platform: NodeJS.Platform;
  installed: boolean;
  running: boolean;
  serviceFile: string;
  logPath: string;
  host: string;
  port: number;
  url: string;
  pid: number | null;
  startedAt: string | null;
  state: DaemonStateRecord | null;
}

function xmlEscape(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export function defaultServiceLogPath(
  home = getFaFaHome(),
  platform: NodeJS.Platform = process.platform,
  userHome = homedir(),
): string {
  if (platform === "darwin") {
    return join(userHome, "Library", "Logs", "fafa", "daemon.log");
  }
  return join(home, "logs", "daemon.log");
}

export function serviceDefinitionPath(
  home = getFaFaHome(),
  platform: NodeJS.Platform = process.platform,
  userHome = homedir(),
): string {
  if (platform === "darwin") {
    return join(userHome, "Library", "LaunchAgents", `${MACOS_LAUNCHD_LABEL}.plist`);
  }
  if (platform === "linux") {
    return join(userHome, ".config", "systemd", "user", LINUX_SYSTEMD_UNIT);
  }
  return join(home, "service", "fafa-workbench.cmd");
}

export function renderLaunchdPlist(input: {
  label?: string;
  nodePath: string;
  cliScript: string;
  home: string;
  port: number;
  logPath: string;
  pathEnv: string;
}): string {
  const label = input.label ?? MACOS_LAUNCHD_LABEL;
  const args = [
    input.nodePath,
    input.cliScript,
    "ui",
    "--foreground",
    "--no-open",
    "--port",
    String(input.port),
    "--home",
    input.home,
  ];
  const argsXml = args.map((arg) => `      <string>${xmlEscape(arg)}</string>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>Label</key>
    <string>${xmlEscape(label)}</string>
    <key>ProgramArguments</key>
    <array>
${argsXml}
    </array>
    <key>EnvironmentVariables</key>
    <dict>
      <key>PATH</key>
      <string>${xmlEscape(input.pathEnv)}</string>
      <key>FAFA_HOME</key>
      <string>${xmlEscape(input.home)}</string>
    </dict>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>${xmlEscape(input.logPath)}</string>
    <key>StandardErrorPath</key>
    <string>${xmlEscape(input.logPath)}</string>
  </dict>
</plist>
`;
}

function quoteSystemdArg(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

export function renderSystemdUnit(input: {
  nodePath: string;
  cliScript: string;
  home: string;
  port: number;
  logPath: string;
}): string {
  const execStart = [
    quoteSystemdArg(input.nodePath),
    quoteSystemdArg(input.cliScript),
    "ui",
    "--foreground",
    "--no-open",
    "--port",
    String(input.port),
    "--home",
    quoteSystemdArg(input.home),
  ].join(" ");
  return `[Unit]
Description=FaFa Local Web Workbench
After=network.target

[Service]
Type=simple
ExecStart=${execStart}
Environment=FAFA_HOME=${quoteSystemdArg(input.home)}
Restart=on-failure
RestartSec=3
StandardOutput=append:${input.logPath}
StandardError=append:${input.logPath}

[Install]
WantedBy=default.target
`;
}

export function renderWindowsServiceScript(input: {
  nodePath: string;
  cliScript: string;
  home: string;
  port: number;
  logPath: string;
}): string {
  return `@echo off
set "FAFA_HOME=${input.home}"
"${input.nodePath}" "${input.cliScript}" ui --foreground --no-open --port ${input.port} --home "${input.home}" >> "${input.logPath}" 2>&1
`;
}

async function waitForDaemonReady(home: string, timeoutMs = 4500): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const probed = await probeRunningDaemon(home);
    if (probed.running) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

function resolveServiceContext(options: ServiceManagerOptions) {
  const platform = options.platform ?? process.platform;
  const userHome = options.userHome ?? homedir();
  const home = options.home ? resolve(options.home) : getFaFaHome();
  const port = options.port ?? DEFAULT_WEB_PORT;
  const nodePath = options.nodePath ?? process.execPath;
  const cliScript = options.cliScript ? resolve(options.cliScript) : resolve(process.argv[1] ?? "");
  const uid = options.uid ?? (typeof process.getuid === "function" ? process.getuid() : 0);
  const pathEnv =
    options.pathEnv ?? process.env.PATH ?? "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";
  const runner = options.runner ?? defaultRunner;
  const serviceFile = serviceDefinitionPath(home, platform, userHome);
  const logPath = defaultServiceLogPath(home, platform, userHome);
  return { platform, userHome, home, port, nodePath, cliScript, uid, pathEnv, runner, serviceFile, logPath };
}

export async function getUserServiceStatus(
  options: ServiceManagerOptions = {},
): Promise<ServiceStatusResult> {
  const ctx = resolveServiceContext(options);
  const [installed, probed] = await Promise.all([fileExists(ctx.serviceFile), probeRunningDaemon(ctx.home)]);
  const state = probed.state ?? (await readDaemonState(ctx.home));
  const port = state?.port ?? ctx.port;
  const host = state?.host ?? DEFAULT_WEB_HOST;
  return {
    platform: ctx.platform,
    installed,
    running: probed.running,
    serviceFile: ctx.serviceFile,
    logPath: ctx.logPath,
    host,
    port,
    url: `http://${host}:${port}`,
    pid: probed.running ? (state?.pid ?? null) : null,
    startedAt: probed.running ? (state?.startedAt ?? null) : null,
    state,
  };
}

export async function installUserService(options: ServiceManagerOptions = {}): Promise<ServiceStatusResult> {
  const ctx = resolveServiceContext(options);
  if (!ctx.cliScript) {
    throw new FaFaError("CONFIG_INVALID", "Unable to determine FaFa CLI entry script path");
  }
  await mkdir(dirname(ctx.serviceFile), { recursive: true });
  await mkdir(dirname(ctx.logPath), { recursive: true });
  await mkdir(ctx.home, { recursive: true, mode: 0o700 });

  if (ctx.platform === "darwin") {
    const plist = renderLaunchdPlist({
      nodePath: ctx.nodePath,
      cliScript: ctx.cliScript,
      home: ctx.home,
      port: ctx.port,
      logPath: ctx.logPath,
      pathEnv: ctx.pathEnv,
    });
    await writeFile(ctx.serviceFile, plist, "utf8");
    await ctx.runner("launchctl", ["bootout", `gui/${ctx.uid}/${MACOS_LAUNCHD_LABEL}`]);
    const boot = await ctx.runner("launchctl", ["bootstrap", `gui/${ctx.uid}`, ctx.serviceFile]);
    if (boot.exitCode !== 0) {
      throw new FaFaError(
        "CONFIG_INVALID",
        `Failed to load macOS LaunchAgent (${boot.stderr.trim() || `exit ${boot.exitCode}`})`,
      );
    }
    await ctx.runner("launchctl", ["kickstart", "-k", `gui/${ctx.uid}/${MACOS_LAUNCHD_LABEL}`]);
  } else if (ctx.platform === "linux") {
    const unit = renderSystemdUnit({
      nodePath: ctx.nodePath,
      cliScript: ctx.cliScript,
      home: ctx.home,
      port: ctx.port,
      logPath: ctx.logPath,
    });
    await writeFile(ctx.serviceFile, unit, "utf8");
    const reload = await ctx.runner("systemctl", ["--user", "daemon-reload"]);
    if (reload.exitCode !== 0) {
      throw new FaFaError(
        "CONFIG_INVALID",
        `Failed to reload systemd user daemon (${reload.stderr.trim() || `exit ${reload.exitCode}`})`,
      );
    }
    const enable = await ctx.runner("systemctl", ["--user", "enable", "--now", LINUX_SYSTEMD_UNIT]);
    if (enable.exitCode !== 0) {
      throw new FaFaError(
        "CONFIG_INVALID",
        `Failed to enable systemd service (${enable.stderr.trim() || `exit ${enable.exitCode}`})`,
      );
    }
    const restart = await ctx.runner("systemctl", ["--user", "restart", LINUX_SYSTEMD_UNIT]);
    if (restart.exitCode !== 0) {
      throw new FaFaError(
        "CONFIG_INVALID",
        `Failed to restart systemd service (${restart.stderr.trim() || `exit ${restart.exitCode}`})`,
      );
    }
  } else if (ctx.platform === "win32") {
    const script = renderWindowsServiceScript({
      nodePath: ctx.nodePath,
      cliScript: ctx.cliScript,
      home: ctx.home,
      port: ctx.port,
      logPath: ctx.logPath,
    });
    await writeFile(ctx.serviceFile, script, "utf8");
    const create = await ctx.runner("schtasks", [
      "/Create",
      "/TN",
      WINDOWS_TASK_NAME,
      "/SC",
      "ONLOGON",
      "/TR",
      `"${ctx.serviceFile}"`,
      "/F",
    ]);
    if (create.exitCode !== 0) {
      throw new FaFaError(
        "CONFIG_INVALID",
        `Failed to register Windows scheduled task (${create.stderr.trim() || `exit ${create.exitCode}`})`,
      );
    }
    await ctx.runner("schtasks", ["/Run", "/TN", WINDOWS_TASK_NAME]);
  } else {
    throw new FaFaError("CONFIG_INVALID", `Unsupported platform for background service: ${ctx.platform}`);
  }

  if (!options.runner) {
    await waitForDaemonReady(ctx.home);
  }
  return getUserServiceStatus(options);
}

export async function uninstallUserService(
  options: ServiceManagerOptions = {},
): Promise<ServiceStatusResult> {
  const ctx = resolveServiceContext(options);
  if (ctx.platform === "darwin") {
    await ctx.runner("launchctl", ["bootout", `gui/${ctx.uid}/${MACOS_LAUNCHD_LABEL}`]);
  } else if (ctx.platform === "linux") {
    await ctx.runner("systemctl", ["--user", "disable", "--now", LINUX_SYSTEMD_UNIT]);
  } else if (ctx.platform === "win32") {
    await ctx.runner("schtasks", ["/End", "/TN", WINDOWS_TASK_NAME]);
    await ctx.runner("schtasks", ["/Delete", "/TN", WINDOWS_TASK_NAME, "/F"]);
  }

  await rm(ctx.serviceFile, { force: true }).catch(() => {});
  if (!options.runner) {
    const probed = await probeRunningDaemon(ctx.home);
    if (probed.running && probed.state) {
      try {
        process.kill(probed.state.pid, "SIGTERM");
      } catch {
        // Already exited.
      }
      await clearDaemonState(probed.state.pid, ctx.home);
    } else if (probed.state) {
      await clearDaemonState(probed.state.pid, ctx.home);
    }
  }
  return getUserServiceStatus(options);
}

export async function startUserService(options: ServiceManagerOptions = {}): Promise<ServiceStatusResult> {
  const ctx = resolveServiceContext(options);
  if (!(await fileExists(ctx.serviceFile))) {
    throw new FaFaError(
      "CONFIG_INVALID",
      "FaFa background service is not installed. Run `fafa service install` first.",
    );
  }
  if (ctx.platform === "darwin") {
    await ctx.runner("launchctl", ["bootstrap", `gui/${ctx.uid}`, ctx.serviceFile]);
    const kickstart = await ctx.runner("launchctl", [
      "kickstart",
      "-k",
      `gui/${ctx.uid}/${MACOS_LAUNCHD_LABEL}`,
    ]);
    if (kickstart.exitCode !== 0) {
      throw new FaFaError(
        "CONFIG_INVALID",
        `Failed to start macOS LaunchAgent (${kickstart.stderr.trim() || `exit ${kickstart.exitCode}`})`,
      );
    }
  } else if (ctx.platform === "linux") {
    const started = await ctx.runner("systemctl", ["--user", "start", LINUX_SYSTEMD_UNIT]);
    if (started.exitCode !== 0) {
      throw new FaFaError(
        "CONFIG_INVALID",
        `Failed to start systemd service (${started.stderr.trim() || `exit ${started.exitCode}`})`,
      );
    }
  } else if (ctx.platform === "win32") {
    const started = await ctx.runner("schtasks", ["/Run", "/TN", WINDOWS_TASK_NAME]);
    if (started.exitCode !== 0) {
      throw new FaFaError(
        "CONFIG_INVALID",
        `Failed to start Windows scheduled task (${started.stderr.trim() || `exit ${started.exitCode}`})`,
      );
    }
  }
  if (!options.runner) {
    const ready = await waitForDaemonReady(ctx.home);
    if (!ready) {
      throw new FaFaError("CONFIG_INVALID", "FaFa background service did not become ready in time");
    }
  }
  return getUserServiceStatus(options);
}

export async function stopUserService(options: ServiceManagerOptions = {}): Promise<ServiceStatusResult> {
  const ctx = resolveServiceContext(options);
  if (ctx.platform === "darwin") {
    await ctx.runner("launchctl", ["bootout", `gui/${ctx.uid}/${MACOS_LAUNCHD_LABEL}`]);
  } else if (ctx.platform === "linux") {
    await ctx.runner("systemctl", ["--user", "stop", LINUX_SYSTEMD_UNIT]);
  } else if (ctx.platform === "win32") {
    await ctx.runner("schtasks", ["/End", "/TN", WINDOWS_TASK_NAME]);
  }
  if (!options.runner) {
    const probed = await probeRunningDaemon(ctx.home);
    if (probed.running && probed.state) {
      try {
        process.kill(probed.state.pid, "SIGTERM");
      } catch {
        // Already exited.
      }
      await clearDaemonState(probed.state.pid, ctx.home);
    } else if (probed.state) {
      await clearDaemonState(probed.state.pid, ctx.home);
    }
  }
  return getUserServiceStatus(options);
}

export async function restartUserService(options: ServiceManagerOptions = {}): Promise<ServiceStatusResult> {
  await stopUserService(options);
  return startUserService(options);
}

export async function readServiceLogs(
  options: ServiceManagerOptions & { lines?: number } = {},
): Promise<{ logPath: string; lines: string[] }> {
  const ctx = resolveServiceContext(options);
  const limit = Math.min(2000, Math.max(1, Math.trunc(options.lines ?? 80)));
  if (!(await fileExists(ctx.logPath))) {
    return { logPath: ctx.logPath, lines: [] };
  }
  const content = await readFile(ctx.logPath, "utf8");
  const allLines = content.split(/\r?\n/).filter((line, idx, arr) => idx < arr.length - 1 || line.length > 0);
  return {
    logPath: ctx.logPath,
    lines: allLines.slice(-limit),
  };
}
