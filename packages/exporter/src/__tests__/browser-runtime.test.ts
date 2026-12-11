import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { chromium } from "playwright-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inspectBrowserRuntime, installBrowserRuntime } from "../browser-runtime.js";
import {
  type BrowserAdapter,
  type BrowserContextAdapter,
  type BrowserPageAdapter,
  exportDocument,
} from "../index.js";

vi.mock("playwright-core", () => ({
  chromium: {
    launch: vi.fn(),
  },
}));

const require = createRequire(import.meta.url);
const launchChromium = vi.mocked(chromium.launch);
const temporaryDirectories: string[] = [];
const runtimeIdentity = {
  playwrightVersion: "1.58.2",
  platform: "darwin" as const,
  arch: "arm64" as const,
};

beforeEach(() => {
  launchChromium.mockReset();
});

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

async function createHome(): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), "fafa-export-runtime-"));
  temporaryDirectories.push(home);
  return home;
}

async function createExecutable(path: string): Promise<void> {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, "#!/bin/sh\n");
  if (process.platform !== "win32") await chmod(path, 0o755);
}

async function writeManifest(
  home: string,
  executablePath: string,
  overrides: Partial<typeof runtimeIdentity> = {},
): Promise<void> {
  const directory = join(home, "browsers");
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, "manifest.json"),
    `${JSON.stringify({
      ...runtimeIdentity,
      ...overrides,
      executablePath,
    })}\n`,
  );
}

describe("inspectBrowserRuntime", () => {
  it("prefers an explicit executable over a matching managed runtime", async () => {
    const home = await createHome();
    const explicitPath = join(home, "explicit", "chrome");
    const managedPath = join(home, "browsers", "managed-chrome");
    await Promise.all([createExecutable(explicitPath), createExecutable(managedPath)]);
    await writeManifest(home, managedPath);
    const probeChannel = vi.fn(async () => true);

    const status = await inspectBrowserRuntime({
      home,
      browserPath: explicitPath,
      ...runtimeIdentity,
      probeChannel,
    });

    expect(status).toEqual({
      status: "ready",
      source: "explicit",
      executablePath: explicitPath,
    });
    expect(probeChannel).not.toHaveBeenCalled();
  });

  it("uses a matching managed runtime before probing system channels", async () => {
    const home = await createHome();
    const managedPath = join(home, "browsers", "managed-chrome");
    await createExecutable(managedPath);
    await writeManifest(home, managedPath);
    const probeChannel = vi.fn(async () => true);

    const status = await inspectBrowserRuntime({
      home,
      ...runtimeIdentity,
      probeChannel,
    });

    expect(status).toEqual({
      status: "ready",
      source: "managed",
      executablePath: managedPath,
    });
    expect(probeChannel).not.toHaveBeenCalled();
  });

  it("falls back from an invalid manifest to chrome and then msedge", async () => {
    const home = await createHome();
    const stalePath = join(home, "browsers", "stale-chrome");
    await createExecutable(stalePath);
    await writeManifest(home, stalePath, { playwrightVersion: "1.57.0" });
    const probeChannel = vi.fn(async (channel: "chrome" | "msedge") => channel === "msedge");

    const status = await inspectBrowserRuntime({
      home,
      ...runtimeIdentity,
      probeChannel,
    });

    expect(status).toEqual({ status: "ready", source: "msedge", channel: "msedge" });
    expect(probeChannel.mock.calls).toEqual([["chrome"], ["msedge"]]);
  });

  it("reports missing when neither managed nor system browsers are available", async () => {
    const home = await createHome();
    const probeChannel = vi.fn(async () => false);

    const status = await inspectBrowserRuntime({
      home,
      ...runtimeIdentity,
      probeChannel,
    });

    expect(status).toEqual({ status: "missing", source: "missing" });
    expect(probeChannel.mock.calls).toEqual([["chrome"], ["msedge"]]);
  });

  it("probes official system channels with the Chromium sandbox enabled", async () => {
    const home = await createHome();
    const close = vi.fn(async () => undefined);
    launchChromium.mockResolvedValueOnce({ close } as never);

    const status = await inspectBrowserRuntime({
      home,
      ...runtimeIdentity,
    });

    expect(status).toEqual({ status: "ready", source: "chrome", channel: "chrome" });
    expect(launchChromium).toHaveBeenCalledWith({
      channel: "chrome",
      headless: true,
      chromiumSandbox: true,
    });
    expect(close).toHaveBeenCalledOnce();
  });

  it("rejects an explicit path that points to a directory", async () => {
    const home = await createHome();
    const browserDirectory = join(home, "not-a-browser");
    await mkdir(browserDirectory);

    const status = await inspectBrowserRuntime({
      home,
      browserPath: browserDirectory,
      ...runtimeIdentity,
      probeChannel: async () => false,
    });

    expect(status).toEqual({ status: "missing", source: "missing" });
  });

  it.skipIf(process.platform === "win32")("rejects an explicit file without execute permission", async () => {
    const home = await createHome();
    const browserPath = join(home, "non-executable-browser");
    await writeFile(browserPath, "#!/bin/sh\n", { mode: 0o644 });

    const status = await inspectBrowserRuntime({
      home,
      browserPath,
      ...runtimeIdentity,
      probeChannel: async () => false,
    });

    expect(status).toEqual({ status: "missing", source: "missing" });
  });

  it("rejects a matching managed manifest whose executable is a directory", async () => {
    const home = await createHome();
    const managedPath = join(home, "browsers", "not-an-executable");
    await mkdir(managedPath, { recursive: true });
    await writeManifest(home, managedPath);

    const status = await inspectBrowserRuntime({
      home,
      ...runtimeIdentity,
      probeChannel: async () => false,
    });

    expect(status).toEqual({ status: "missing", source: "missing" });
  });
});

describe("installBrowserRuntime", () => {
  it("installs only when called and atomically records the managed executable", async () => {
    const home = await createHome();
    const browserDirectory = join(home, "browsers");
    const managedPath = join(browserDirectory, "chromium-headless-shell", "chrome");
    const originalBrowsersPath = process.env.PLAYWRIGHT_BROWSERS_PATH;
    const runInstaller = vi.fn(
      async (request: { browserDirectory: string; environment: NodeJS.ProcessEnv }): Promise<string> => {
        expect(request.browserDirectory).toBe(browserDirectory);
        expect(request.environment.PLAYWRIGHT_BROWSERS_PATH).toBe(browserDirectory);
        await createExecutable(managedPath);
        return managedPath;
      },
    );

    expect(runInstaller).not.toHaveBeenCalled();
    const status = await installBrowserRuntime({
      home,
      ...runtimeIdentity,
      runInstaller,
    });

    expect(status).toEqual({
      status: "ready",
      source: "managed",
      executablePath: managedPath,
    });
    expect(runInstaller).toHaveBeenCalledOnce();
    expect(process.env.PLAYWRIGHT_BROWSERS_PATH).toBe(originalBrowsersPath);
    await expect(readFile(join(browserDirectory, "manifest.json"), "utf8")).resolves.toBe(
      `${JSON.stringify(
        {
          ...runtimeIdentity,
          executablePath: managedPath,
        },
        null,
        2,
      )}\n`,
    );
  });

  it("resolves the installed headless-shell executable from a real fake Playwright cache", async () => {
    const home = await createHome();
    const browserDirectory = join(home, "browsers");
    const playwrightRoot = dirname(require.resolve("playwright-core/package.json"));
    const browsers = JSON.parse(await readFile(join(playwrightRoot, "browsers.json"), "utf8")) as {
      browsers: Array<{ name: string; revision: string }>;
    };
    const revision = browsers.browsers.find(
      (browser) => browser.name === "chromium-headless-shell",
    )?.revision;
    expect(revision).toBeTruthy();
    const platformExecutable =
      process.platform === "darwin"
        ? [
            process.arch === "arm64" ? "chrome-headless-shell-mac-arm64" : "chrome-headless-shell-mac-x64",
            "chrome-headless-shell",
          ]
        : process.platform === "win32"
          ? ["chrome-headless-shell-win64", "chrome-headless-shell.exe"]
          : process.arch === "arm64"
            ? ["chrome-linux", "headless_shell"]
            : ["chrome-headless-shell-linux64", "chrome-headless-shell"];
    const executablePath = join(
      browserDirectory,
      `chromium_headless_shell-${revision}`,
      ...platformExecutable,
    );
    await createExecutable(executablePath);
    const runtimeModule = (await import("../browser-runtime.js")) as unknown as {
      resolveHeadlessShellExecutable(browserDirectory: string): Promise<string>;
    };

    await expect(runtimeModule.resolveHeadlessShellExecutable(browserDirectory)).resolves.toBe(
      executablePath,
    );
  });
});

function browserFixture(
  overrides: Partial<BrowserPageAdapter> = {},
  cleanup: {
    contextClose?: () => Promise<void>;
    browserClose?: () => Promise<void>;
  } = {},
): {
  adapter: BrowserAdapter;
  browserClose: ReturnType<typeof vi.fn>;
  contextClose: ReturnType<typeof vi.fn>;
  launch: ReturnType<typeof vi.fn>;
  newContext: ReturnType<typeof vi.fn>;
  page: BrowserPageAdapter;
} {
  const page: BrowserPageAdapter = {
    route: vi.fn(async () => undefined),
    setContent: vi.fn(async () => undefined),
    emulateMedia: vi.fn(async () => undefined),
    pdf: vi.fn(async () => new Uint8Array([0x25, 0x50, 0x44, 0x46])),
    screenshot: vi.fn(async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47])),
    ...overrides,
  };
  const contextClose = vi.fn(cleanup.contextClose ?? (async () => undefined));
  const context: BrowserContextAdapter = {
    newPage: vi.fn(async () => page),
    close: contextClose,
  };
  const newContext = vi.fn(async () => context);
  const browserClose = vi.fn(cleanup.browserClose ?? (async () => undefined));
  const launch = vi.fn(async () => ({
    newContext,
    close: browserClose,
  }));
  return {
    adapter: { launch },
    browserClose,
    contextClose,
    launch,
    newContext,
    page,
  };
}

const explicitRuntime = {
  status: "ready" as const,
  source: "explicit" as const,
  executablePath: "/configured/chrome",
};

describe("exportDocument", () => {
  it("returns UTF-8 HTML without launching a browser", async () => {
    const browser = browserFixture();

    const result = await exportDocument(
      {
        format: "html",
        title: "HTML export",
        articleHtml: "<p>正文</p>",
        home: "/unused",
        appearance: "night",
      },
      { browser: browser.adapter },
    );

    expect(result).toMatchObject({
      format: "html",
      mimeType: "text/html; charset=utf-8",
      extension: "html",
      browserSource: "none",
      appearance: "night",
    });
    const html = new TextDecoder().decode(result.bytes);
    expect(html).toContain("<p>正文</p>");
    expect(html).toContain('data-fafa-appearance="night"');
    expect(browser.launch).not.toHaveBeenCalled();
  });

  it("exports an A4 PDF with print backgrounds and closes browser resources", async () => {
    const browser = browserFixture();

    const result = await exportDocument(
      {
        format: "pdf",
        title: "PDF export",
        articleHtml: "<p>正文</p>",
        home: "/unused",
      },
      {
        browser: browser.adapter,
        inspectRuntime: async () => explicitRuntime,
      },
    );

    expect(result).toMatchObject({
      format: "pdf",
      mimeType: "application/pdf",
      extension: "pdf",
      browserSource: "explicit",
      appearance: "day",
    });
    expect(browser.launch).toHaveBeenCalledWith({
      executablePath: "/configured/chrome",
      chromiumSandbox: true,
    });
    expect(browser.page.pdf).toHaveBeenCalledWith({
      format: "A4",
      printBackground: true,
    });
    expect(browser.contextClose).toHaveBeenCalledOnce();
    expect(browser.browserClose).toHaveBeenCalledOnce();
  });

  it("exports a full-page PNG at the default width and DPR", async () => {
    const browser = browserFixture();

    const result = await exportDocument(
      {
        format: "png",
        title: "PNG export",
        articleHtml: "<p>正文</p>",
        home: "/unused",
      },
      {
        browser: browser.adapter,
        inspectRuntime: async () => explicitRuntime,
      },
    );

    expect(result).toMatchObject({
      format: "png",
      mimeType: "image/png",
      extension: "png",
      browserSource: "explicit",
    });
    expect(browser.newContext).toHaveBeenCalledWith({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
    });
    expect(browser.page.screenshot).toHaveBeenCalledWith({
      type: "png",
      fullPage: true,
    });
    expect(browser.contextClose).toHaveBeenCalledOnce();
    expect(browser.browserClose).toHaveBeenCalledOnce();
  });

  it.each(["pdf", "png"] as const)("closes browser resources when %s generation fails", async (format) => {
    const failure = new Error(`${format} failed`);
    const browser = browserFixture({
      [format === "pdf" ? "pdf" : "screenshot"]: vi.fn(async () => {
        throw failure;
      }),
    });

    await expect(
      exportDocument(
        {
          format,
          title: `${format} export`,
          articleHtml: "<p>正文</p>",
          home: "/unused",
        },
        {
          browser: browser.adapter,
          inspectRuntime: async () => explicitRuntime,
        },
      ),
    ).rejects.toMatchObject({ code: "EXPORT_FAILED" });
    expect(browser.contextClose).toHaveBeenCalledOnce();
    expect(browser.browserClose).toHaveBeenCalledOnce();
  });

  it("maps browser launch failures to EXPORT_FAILED", async () => {
    const launch = vi.fn(async () => {
      throw new Error("launch failed");
    });

    await expect(
      exportDocument(
        {
          format: "pdf",
          title: "PDF export",
          articleHtml: "<p>正文</p>",
          home: "/unused",
        },
        {
          browser: { launch },
          inspectRuntime: async () => explicitRuntime,
        },
      ),
    ).rejects.toMatchObject({
      code: "EXPORT_FAILED",
      details: { cause: "launch failed" },
    });
  });

  it("keeps the export error and closes the browser when context cleanup fails", async () => {
    const browser = browserFixture(
      {
        pdf: vi.fn(async () => {
          throw new Error("render failed");
        }),
      },
      {
        contextClose: async () => {
          throw new Error("context close failed");
        },
      },
    );

    await expect(
      exportDocument(
        {
          format: "pdf",
          title: "PDF export",
          articleHtml: "<p>正文</p>",
          home: "/unused",
        },
        {
          browser: browser.adapter,
          inspectRuntime: async () => explicitRuntime,
        },
      ),
    ).rejects.toMatchObject({
      code: "EXPORT_FAILED",
      details: { cause: "render failed" },
    });
    expect(browser.contextClose).toHaveBeenCalledOnce();
    expect(browser.browserClose).toHaveBeenCalledOnce();
  });

  it("falls back to a system browser channel when a managed runtime fails to launch and reports BROWSER_NOT_FOUND if none launch", async () => {
    const managedRuntime = {
      status: "ready" as const,
      source: "managed" as const,
      executablePath: "/broken/managed-chromium",
    };
    const fallbackBrowser = browserFixture();
    const launchFallback = vi.fn(
      async (options: { executablePath?: string; channel?: "chrome" | "msedge"; chromiumSandbox: true }) => {
        if (options.executablePath) throw new Error("shared library missing");
        if (options.channel === "chrome") return fallbackBrowser.adapter.launch(options);
        throw new Error("no edge");
      },
    );

    const exported = await exportDocument(
      {
        format: "pdf",
        title: "Fallback PDF",
        articleHtml: "<p>正文</p>",
        home: "/unused",
      },
      {
        browser: { launch: launchFallback },
        inspectRuntime: async () => managedRuntime,
      },
    );
    expect(exported.browserSource).toBe("chrome");

    const launchAllFail = vi.fn(async () => {
      throw new Error("broken runtime");
    });
    await expect(
      exportDocument(
        {
          format: "pdf",
          title: "Broken PDF",
          articleHtml: "<p>正文</p>",
          home: "/unused",
        },
        {
          browser: { launch: launchAllFail },
          inspectRuntime: async () => managedRuntime,
        },
      ),
    ).rejects.toMatchObject({
      code: "BROWSER_NOT_FOUND",
      details: { cause: "broken runtime" },
    });
  });
});
