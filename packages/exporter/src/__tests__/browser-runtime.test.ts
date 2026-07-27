import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { inspectBrowserRuntime, installBrowserRuntime } from "../browser-runtime.js";
import {
  type BrowserAdapter,
  type BrowserContextAdapter,
  type BrowserPageAdapter,
  exportDocument,
} from "../index.js";

const temporaryDirectories: string[] = [];
const runtimeIdentity = {
  playwrightVersion: "1.58.2",
  platform: "darwin" as const,
  arch: "arm64" as const,
};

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
});

function browserFixture(overrides: Partial<BrowserPageAdapter> = {}): {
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
  const contextClose = vi.fn(async () => undefined);
  const context: BrowserContextAdapter = {
    newPage: vi.fn(async () => page),
    close: contextClose,
  };
  const newContext = vi.fn(async () => context);
  const browserClose = vi.fn(async () => undefined);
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
      },
      { browser: browser.adapter },
    );

    expect(result).toMatchObject({
      format: "html",
      mimeType: "text/html; charset=utf-8",
      extension: "html",
      browserSource: "none",
    });
    expect(new TextDecoder().decode(result.bytes)).toContain("<p>正文</p>");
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
    });
    expect(browser.launch).toHaveBeenCalledWith({ executablePath: "/configured/chrome" });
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
});
