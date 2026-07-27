import { FaFaError } from "@fafa/domain";
import {
  type BrowserRuntimeSource,
  type BrowserRuntimeStatus,
  type InspectBrowserRuntimeOptions,
  inspectBrowserRuntime,
} from "./browser-runtime.js";
import { createExportDocument } from "./document.js";

export * from "./browser-runtime.js";
export * from "./document.js";

export const EXPORT_FORMATS = ["html", "pdf", "png"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export interface ExportDocumentOptions {
  format: ExportFormat;
  title: string;
  articleHtml: string;
  home: string;
  width?: number;
  browserPath?: string;
}

export interface ArticleExportResult {
  format: ExportFormat;
  bytes: Uint8Array;
  mimeType: string;
  extension: ExportFormat;
  buildHash: string;
  browserSource: BrowserRuntimeSource | "none";
}

export type ExportDocumentResult = Omit<ArticleExportResult, "buildHash">;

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
  launch(options: { executablePath?: string; channel?: "chrome" | "msedge" }): Promise<{
    newContext(options: {
      viewport: { width: number; height: number };
      deviceScaleFactor: number;
    }): Promise<BrowserContextAdapter>;
    close(): Promise<void>;
  }>;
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

function launchOptions(runtime: Extract<BrowserRuntimeStatus, { status: "ready" }>): {
  executablePath?: string;
  channel?: "chrome" | "msedge";
} {
  if (runtime.executablePath) return { executablePath: runtime.executablePath };
  if (runtime.channel) return { channel: runtime.channel };
  throw new FaFaError("BROWSER_NOT_FOUND", "The selected browser runtime cannot be launched");
}

function result(
  format: ExportFormat,
  bytes: Uint8Array,
  browserSource: BrowserRuntimeSource | "none",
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
  };
}

export async function exportDocument(
  options: ExportDocumentOptions,
  dependencies: ExportDocumentDependencies = {},
): Promise<ExportDocumentResult> {
  const width = options.format === "png" ? (options.width ?? DEFAULT_PNG_WIDTH) : A4_VIEWPORT.width;
  const html = createExportDocument({
    title: options.title,
    articleHtml: options.articleHtml,
    width,
  });
  if (options.format === "html") {
    return result("html", new TextEncoder().encode(html), "none");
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
  const browser = await browserAdapter.launch(launchOptions(runtime));
  let context: BrowserContextAdapter | undefined;
  try {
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
      return result("pdf", await page.pdf({ format: "A4", printBackground: true }), runtime.source);
    }
    return result("png", await page.screenshot({ type: "png", fullPage: true }), runtime.source);
  } catch (error) {
    if (error instanceof FaFaError) throw error;
    throw new FaFaError("EXPORT_FAILED", `Could not export ${options.format.toUpperCase()} document`, {
      cause: error instanceof Error ? error.message : String(error),
    });
  } finally {
    await context?.close();
    await browser.close();
  }
}
