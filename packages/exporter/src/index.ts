import { FaFaError } from "@fafa/domain";
import type { ExportAppearance, ExportFormat } from "./filename.js";
import {
  type BrowserRuntimeSource,
  type BrowserRuntimeStatus,
  type InspectBrowserRuntimeOptions,
  inspectBrowserRuntime,
} from "./browser-runtime.js";
import { createExportDocument } from "./document.js";

export * from "./browser-runtime.js";
export * from "./document.js";
export * from "./filename.js";

export interface ExportDocumentOptions {
  format: ExportFormat;
  title: string;
  articleHtml: string;
  home: string;
  width?: number;
  browserPath?: string;
  appearance?: ExportAppearance;
}

export interface ArticleExportResult {
  articleId: string;
  format: ExportFormat;
  bytes: Uint8Array;
  mimeType: string;
  extension: ExportFormat;
  buildHash: string;
  browserSource: BrowserRuntimeSource | "none";
  appearance: ExportAppearance;
}

export type ExportDocumentResult = Omit<ArticleExportResult, "articleId" | "buildHash">;

export interface BrowserRouteAdapter {
  abort(): Promise<void>;
}

export interface BrowserPageAdapter {
  route(matcher: RegExp, handler: (route: BrowserRouteAdapter) => Promise<void>): Promise<void>;
  setContent(html: string, options: { waitUntil: "load" }): Promise<void>;
  emulateMedia(options: { media: "screen" }): Promise<void>;
  pdf(options: { format: "A4"; printBackground: true }): Promise<Uint8Array>;
  screenshot(options: { type: "png"; fullPage: true }): Promise<Uint8Array>;
}

export interface BrowserContextAdapter {
  newPage(): Promise<BrowserPageAdapter>;
  close(): Promise<void>;
}

export interface BrowserAdapter {
  launch(options: {
    executablePath?: string;
    channel?: "chrome" | "msedge";
    chromiumSandbox: true;
  }): Promise<BrowserInstanceAdapter>;
}

export interface BrowserInstanceAdapter {
  newContext(options: {
    viewport: { width: number; height: number };
    deviceScaleFactor: number;
  }): Promise<BrowserContextAdapter>;
  close(): Promise<void>;
}

export interface ExportDocumentDependencies {
  browser?: BrowserAdapter;
  inspectRuntime?: (options: InspectBrowserRuntimeOptions) => Promise<BrowserRuntimeStatus>;
}

const DEFAULT_PNG_WIDTH = 390;
const DEFAULT_PNG_HEIGHT = 844;
const A4_VIEWPORT = { width: 794, height: 1123 } as const;

const defaultBrowserAdapter: BrowserAdapter = {
  async launch(options) {
    const { chromium } = await import("playwright-core");
    const browser = await chromium.launch(options);
    return {
      async newContext(contextOptions) {
        const context = await browser.newContext(contextOptions);
        return {
          async newPage() {
            const page = await context.newPage();
            return {
              async route(matcher, handler) {
                await page.route(matcher, async (route) => handler(route));
              },
              async setContent(html, pageOptions) {
                await page.setContent(html, pageOptions);
              },
              async emulateMedia(mediaOptions) {
                await page.emulateMedia(mediaOptions);
              },
              async pdf(pdfOptions) {
                return page.pdf(pdfOptions);
              },
              async screenshot(screenshotOptions) {
                return page.screenshot(screenshotOptions);
              },
            };
          },
          async close() {
            await context.close();
          },
        };
      },
      async close() {
        await browser.close();
      },
    };
  },
};

type ReadyBrowserRuntime = Extract<BrowserRuntimeStatus, { status: "ready" }>;

function launchOptions(runtime: ReadyBrowserRuntime): {
  executablePath?: string;
  channel?: "chrome" | "msedge";
  chromiumSandbox: true;
} {
  if (runtime.executablePath) {
    return { executablePath: runtime.executablePath, chromiumSandbox: true };
  }
  if (runtime.channel) return { channel: runtime.channel, chromiumSandbox: true };
  throw new FaFaError("BROWSER_NOT_FOUND", "The selected browser runtime cannot be launched");
}

function result(
  format: ExportFormat,
  bytes: Uint8Array,
  browserSource: BrowserRuntimeSource | "none",
  appearance: ExportAppearance,
): ExportDocumentResult {
  const mimeTypes = {
    html: "text/html; charset=utf-8",
    pdf: "application/pdf",
    png: "image/png",
  } as const;
  return {
    format,
    bytes,
    mimeType: mimeTypes[format],
    extension: format,
    browserSource,
    appearance,
  };
}

function exportError(format: "pdf" | "png", error: unknown): FaFaError {
  if (error instanceof FaFaError) return error;
  return new FaFaError("EXPORT_FAILED", `Could not export ${format.toUpperCase()} document`, {
    cause: error instanceof Error ? error.message : String(error),
  });
}

export async function exportDocument(
  options: ExportDocumentOptions,
  dependencies: ExportDocumentDependencies = {},
): Promise<ExportDocumentResult> {
  const width = options.format === "png" ? (options.width ?? DEFAULT_PNG_WIDTH) : A4_VIEWPORT.width;
  const appearance = options.appearance ?? "day";
  const html = createExportDocument({
    title: options.title,
    articleHtml: options.articleHtml,
    width,
    appearance,
  });
  if (options.format === "html") {
    return result("html", new TextEncoder().encode(html), "none", appearance);
  }

  const inspectRuntime = dependencies.inspectRuntime ?? inspectBrowserRuntime;
  const runtime = await inspectRuntime({
    home: options.home,
    ...(options.browserPath ? { browserPath: options.browserPath } : {}),
  });
  if (runtime.status === "missing") {
    throw new FaFaError(
      "BROWSER_NOT_FOUND",
      "No supported browser was found. Install the FaFa browser runtime or configure a browser path.",
    );
  }

  const browserAdapter = dependencies.browser ?? defaultBrowserAdapter;
  let activeRuntime: ReadyBrowserRuntime = runtime;
  let browser: BrowserInstanceAdapter | undefined;
  let context: BrowserContextAdapter | undefined;
  let exportFailure: unknown;
  let exportResult: ExportDocumentResult | undefined;
  try {
    try {
      browser = await browserAdapter.launch(launchOptions(activeRuntime));
    } catch (launchFailure) {
      if (activeRuntime.source !== "managed") {
        throw launchFailure;
      }
      // If the managed runtime binary fails to launch, fall back to system Chrome/Edge channels before reporting missing.
      let fallbackBrowser: BrowserInstanceAdapter | undefined;
      for (const channel of ["chrome", "msedge"] as const) {
        try {
          const candidate: ReadyBrowserRuntime = { status: "ready", source: channel, channel };
          fallbackBrowser = await browserAdapter.launch(launchOptions(candidate));
          activeRuntime = candidate;
          break;
        } catch {
          // Try next channel.
        }
      }
      if (!fallbackBrowser) {
        throw new FaFaError(
          "BROWSER_NOT_FOUND",
          "The managed browser runtime failed to start and no system Chrome or Edge browser is available. Reinstall the FaFa browser runtime or configure --browser-path.",
          { cause: launchFailure instanceof Error ? launchFailure.message : String(launchFailure) },
        );
      }
      browser = fallbackBrowser;
    }
    context = await browser.newContext(
      options.format === "png"
        ? {
            viewport: { width, height: DEFAULT_PNG_HEIGHT },
            deviceScaleFactor: 2,
          }
        : {
            viewport: A4_VIEWPORT,
            deviceScaleFactor: 1,
          },
    );
    const page = await context.newPage();
    await page.route(/^https?:\/\//iu, async (route) => route.abort());
    await page.setContent(html, { waitUntil: "load" });
    if (options.format === "pdf") {
      await page.emulateMedia({ media: "screen" });
      exportResult = result(
        "pdf",
        await page.pdf({ format: "A4", printBackground: true }),
        activeRuntime.source,
        appearance,
      );
    } else {
      exportResult = result(
        "png",
        await page.screenshot({ type: "png", fullPage: true }),
        activeRuntime.source,
        appearance,
      );
    }
  } catch (error) {
    exportFailure = error;
  }

  let cleanupFailure: unknown;
  try {
    await context?.close();
  } catch (error) {
    cleanupFailure = error;
  }
  try {
    await browser?.close();
  } catch (error) {
    cleanupFailure ??= error;
  }
  if (exportFailure) throw exportError(options.format, exportFailure);
  if (cleanupFailure) throw exportError(options.format, cleanupFailure);
  return exportResult as ExportDocumentResult;
}
