import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { FaFaError } from "@fafa/domain";

export type SystemBrowserChannel = "chrome" | "msedge";
export type BrowserRuntimeSource = "explicit" | "managed" | SystemBrowserChannel;

export type BrowserRuntimeStatus =
  | {
      status: "ready";
      source: BrowserRuntimeSource;
      executablePath?: string;
      channel?: SystemBrowserChannel;
    }
  | {
      status: "missing";
      source: "missing";
    };

interface RuntimeIdentity {
  playwrightVersion?: string;
  platform?: NodeJS.Platform;
  arch?: NodeJS.Architecture;
}

export interface InspectBrowserRuntimeOptions extends RuntimeIdentity {
  home: string;
  browserPath?: string;
  probeChannel?: (channel: SystemBrowserChannel) => Promise<boolean>;
}

export interface BrowserInstallerRequest {
  browserDirectory: string;
  cliPath: string;
  environment: NodeJS.ProcessEnv;
}

export interface InstallBrowserRuntimeOptions extends RuntimeIdentity {
  home: string;
  runInstaller?: (request: BrowserInstallerRequest) => Promise<string>;
}

interface BrowserRuntimeManifest {
  playwrightVersion: string;
  platform: NodeJS.Platform;
  arch: NodeJS.Architecture;
  executablePath: string;
}

const require = createRequire(import.meta.url);
const execFileAsync = promisify(execFile);

function currentPlaywrightVersion(): string {
  const packageJson = require("playwright-core/package.json") as { version: string };
  return packageJson.version;
}

function runtimeIdentity(options: RuntimeIdentity): Omit<BrowserRuntimeManifest, "executablePath"> {
  return {
    playwrightVersion: options.playwrightVersion ?? currentPlaywrightVersion(),
    platform: options.platform ?? process.platform,
    arch: options.arch ?? process.arch,
  };
}

async function isExecutable(path: string): Promise<boolean> {
  try {
    if (!(await stat(path)).isFile()) return false;
    if (process.platform !== "win32") await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function isManifest(value: unknown): value is BrowserRuntimeManifest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Partial<BrowserRuntimeManifest>;
  return (
    typeof candidate.playwrightVersion === "string" &&
    typeof candidate.platform === "string" &&
    typeof candidate.arch === "string" &&
    typeof candidate.executablePath === "string"
  );
}

async function readManagedRuntime(
  home: string,
  identity: Omit<BrowserRuntimeManifest, "executablePath">,
): Promise<BrowserRuntimeStatus | undefined> {
  try {
    const value: unknown = JSON.parse(await readFile(join(home, "browsers", "manifest.json"), "utf8"));
    if (
      !isManifest(value) ||
      value.playwrightVersion !== identity.playwrightVersion ||
      value.platform !== identity.platform ||
      value.arch !== identity.arch ||
      !(await isExecutable(value.executablePath))
    ) {
      return undefined;
    }
    return {
      status: "ready",
      source: "managed",
      executablePath: value.executablePath,
    };
  } catch {
    return undefined;
  }
}

async function defaultProbeChannel(channel: SystemBrowserChannel): Promise<boolean> {
  try {
    const { chromium } = await import("playwright-core");
    const browser = await chromium.launch({ channel, headless: true, chromiumSandbox: true });
    await browser.close();
    return true;
  } catch {
    return false;
  }
}

export async function inspectBrowserRuntime(
  options: InspectBrowserRuntimeOptions,
): Promise<BrowserRuntimeStatus> {
  if (options.browserPath && (await isExecutable(options.browserPath))) {
    return {
      status: "ready",
      source: "explicit",
      executablePath: options.browserPath,
    };
  }

  const managed = await readManagedRuntime(options.home, runtimeIdentity(options));
  if (managed) return managed;

  const probeChannel = options.probeChannel ?? defaultProbeChannel;
  for (const channel of ["chrome", "msedge"] as const) {
    if (await probeChannel(channel)) {
      return { status: "ready", source: channel, channel };
    }
  }
  return { status: "missing", source: "missing" };
}

async function defaultRunInstaller(request: BrowserInstallerRequest): Promise<string> {
  await execFileAsync(process.execPath, [request.cliPath, "install", "chromium-headless-shell"], {
    env: request.environment,
  });
  return resolveHeadlessShellExecutable(request.browserDirectory, request.environment);
}

export async function resolveHeadlessShellExecutable(
  browserDirectory: string,
  environment: NodeJS.ProcessEnv = {
    ...process.env,
    PLAYWRIGHT_BROWSERS_PATH: browserDirectory,
  },
): Promise<string> {
  const coreBundleEntry = require.resolve("playwright-core/lib/coreBundle");
  const script = [
    `const loaded = await import(${JSON.stringify(pathToFileURL(coreBundleEntry).href)});`,
    "const coreBundle = loaded.default ?? loaded;",
    "const executable = coreBundle.registry.registry.findExecutable('chromium-headless-shell');",
    "process.stdout.write(executable.executablePath() ?? '');",
  ].join("\n");
  const result = await execFileAsync(process.execPath, ["--input-type=module", "--eval", script], {
    env: environment,
  });
  const executablePath = result.stdout.trim();
  if (!(await isExecutable(executablePath))) {
    throw new Error(`Installed Chromium headless shell was not found: ${executablePath}`);
  }
  return executablePath;
}

async function writeManifestAtomically(path: string, manifest: BrowserRuntimeManifest): Promise<void> {
  const temporaryPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
  await rename(temporaryPath, path);
}

export async function installBrowserRuntime(
  options: InstallBrowserRuntimeOptions,
): Promise<BrowserRuntimeStatus> {
  try {
    const browserDirectory = join(options.home, "browsers");
    await mkdir(browserDirectory, { recursive: true });
    const environment = {
      ...process.env,
      PLAYWRIGHT_BROWSERS_PATH: browserDirectory,
    };
    const runInstaller = options.runInstaller ?? defaultRunInstaller;
    const executablePath = await runInstaller({
      browserDirectory,
      cliPath: join(dirname(require.resolve("playwright-core/package.json")), "cli.js"),
      environment,
    });
    if (!(await isExecutable(executablePath))) {
      throw new Error(`Installed browser executable was not found: ${executablePath}`);
    }

    await writeManifestAtomically(join(browserDirectory, "manifest.json"), {
      ...runtimeIdentity(options),
      executablePath,
    });
    return {
      status: "ready",
      source: "managed",
      executablePath,
    };
  } catch (error) {
    if (error instanceof FaFaError && error.code === "BROWSER_INSTALL_FAILED") throw error;
    throw new FaFaError("BROWSER_INSTALL_FAILED", "Could not install the FaFa browser runtime", {
      cause: error instanceof Error ? error.message : String(error),
    });
  }
}
