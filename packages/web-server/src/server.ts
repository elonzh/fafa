import { randomUUID } from "node:crypto";
import { access, readFile, stat } from "node:fs/promises";
import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, normalize, relative, resolve } from "node:path";
import {
  type ArticleStyleField,
  getFaFaHome,
  listRegisteredLibraries,
  loadLibraryRegistry,
  loadUserConfig,
  registerLibrary,
  removeAccount,
  removeRegisteredLibrary,
  resolveWechatCredential,
  toPublicUserConfig,
  upsertAccount,
} from "@fafa/config";
import { FaFaError } from "@fafa/domain";
import { EXPORT_APPEARANCES, EXPORT_FORMATS, type ExportAppearance, type ExportFormat } from "@fafa/exporter";
import { type SupportedLocale, normalizeLocale } from "@fafa/i18n";
import {
  listCodeHighlightThemes,
  listImageCaptionModes,
  listWechatThemePresets,
} from "@fafa/renderer-wechat";
import { createDefaultWechatClient } from "@fafa/wechat-adapter";
import { DEFAULT_WEB_HOST, DEFAULT_WEB_PORT } from "./constants.js";
import { clearDaemonState, writeDaemonState } from "./daemon.js";
import { browseLocalDirectories } from "./fs-browser.js";
import {
  LibraryRuntime,
  type WebServerDependencies,
  inspectBrowserForWeb,
  installBrowserForWeb,
} from "./runtime.js";
import { isValidHostHeader, isValidSameSiteHeaders, isValidWriteSecurityHeaders } from "./security.js";
import type { WebBrowserStatusPayload, WebPresetsPayload, WebProbeAccountPayload } from "./types.js";

export interface WebWorkbenchServerOptions {
  home?: string;
  host?: string;
  port?: number;
  webDistDir?: string;
  appVersion?: string;
  writeDaemonState?: boolean;
  dependencies?: WebServerDependencies;
}

export type WorkbenchInspectorTab = "style" | "deliver";

export interface WorkbenchUrlTarget {
  libraryId?: string;
  articlePath?: string;
  tab?: WorkbenchInspectorTab;
}

export function buildWorkbenchUrl(baseUrl: string, target: WorkbenchUrlTarget = {}): string {
  const normalizedBase = baseUrl.replace(/\/+$/, "");
  if (!target.libraryId) {
    return `${normalizedBase}/`;
  }
  const url = new URL(`/libraries/${encodeURIComponent(target.libraryId)}`, `${normalizedBase}/`);
  if (target.articlePath) {
    url.searchParams.set("article", target.articlePath);
  }
  if (target.tab === "deliver") {
    url.searchParams.set("tab", "deliver");
  }
  return url.toString();
}

export interface RunningWebWorkbenchServer {
  host: string;
  port: number;
  url: string;
  home: string;
  issueLaunchUrl: (target?: string | WorkbenchUrlTarget) => string;
  close: () => Promise<void>;
}

const MAX_JSON_BODY_BYTES = 2 * 1024 * 1024;

const STATIC_MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function isWriteMethod(method: string): boolean {
  return method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE";
}

function sendJson(
  response: ServerResponse,
  statusCode: number,
  body: unknown,
  extraHeaders: Record<string, string | string[]> = {},
): void {
  const payload = JSON.stringify(body);
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extraHeaders,
  });
  response.end(payload);
}

function sendError(response: ServerResponse, error: unknown): void {
  if (error instanceof FaFaError) {
    const status =
      error.code === "PROJECT_NOT_FOUND" || error.code === "ARTICLE_NOT_FOUND"
        ? 404
        : error.code === "STALE_BUILD"
          ? 409
          : error.code === "CONFIG_INVALID" || error.code === "CHECK_FAILED"
            ? 400
            : error.code === "CREDENTIAL_MISSING"
              ? 400
              : 500;
    sendJson(response, status, {
      ok: false,
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    });
    return;
  }
  const message = error instanceof Error ? error.message : String(error);
  sendJson(response, 500, {
    ok: false,
    error: {
      code: "INTERNAL_ERROR",
      message,
    },
  });
}

async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : (chunk as Buffer);
    total += buf.byteLength;
    if (total > MAX_JSON_BODY_BYTES) {
      throw new FaFaError("CONFIG_INVALID", "Request body exceeds maximum allowed size");
    }
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new FaFaError("CONFIG_INVALID", "Request body is not valid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new FaFaError("CONFIG_INVALID", "Request body must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}

function listPresetsForLocale(locale: SupportedLocale): WebPresetsPayload {
  return {
    themes: listWechatThemePresets(locale).map((theme) => ({
      id: theme.id,
      name: theme.name,
      description: theme.description,
    })),
    codeThemes: listCodeHighlightThemes(locale).map((theme) => ({
      id: theme.id,
      name: theme.name,
    })),
    imageCaptions: listImageCaptionModes(locale).map((mode) => ({
      id: mode.id,
      name: mode.name,
      description: mode.description,
    })),
  };
}

function formatBrowserStatus(status: {
  status: "ready" | "missing";
  source: string;
  executablePath?: string;
  channel?: string;
}): WebBrowserStatusPayload {
  if (status.status !== "ready") {
    return { available: false, source: status.source };
  }
  return {
    available: true,
    source: status.source,
    ...(status.executablePath ? { executablePath: status.executablePath } : {}),
    ...(status.channel ? { channel: status.channel } : {}),
  };
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function resolveLocaleParam(url: URL, body?: Record<string, unknown>): SupportedLocale {
  const fromBody = typeof body?.locale === "string" ? body.locale : undefined;
  const fromQuery = url.searchParams.get("locale") ?? undefined;
  return normalizeLocale(fromBody ?? fromQuery, "zh-CN");
}

function fallbackHtmlPage(appVersion: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>发发 FaFa</title>
</head>
<body>
  <main style="font-family:system-ui,sans-serif;max-width:560px;margin:64px auto;padding:0 20px;line-height:1.6;">
    <h1>发发 FaFa 本地工作台</h1>
    <p>Web 前端静态资源尚未构建（版本 ${appVersion}）。请运行 <code>pnpm --filter @fafa/web build</code> 后刷新页面。</p>
  </main>
</body>
</html>`;
}

export async function startWebWorkbenchServer(
  options: WebWorkbenchServerOptions = {},
): Promise<RunningWebWorkbenchServer> {
  const home = options.home ? resolve(options.home) : getFaFaHome();
  const requestedHost = options.host ?? DEFAULT_WEB_HOST;
  if (requestedHost !== "127.0.0.1" && requestedHost !== "localhost") {
    throw new FaFaError(
      "CONFIG_INVALID",
      `Local web workbench must bind only to loopback (127.0.0.1 or localhost), received: ${requestedHost}`,
    );
  }
  const host = DEFAULT_WEB_HOST;
  const instanceId = randomUUID();
  const requestedPort = options.port ?? DEFAULT_WEB_PORT;
  const appVersion = options.appVersion ?? "0.4.0";
  const dependencies = options.dependencies ?? {};
  const webDistDir = options.webDistDir ? resolve(options.webDistDir) : undefined;

  const runtimes = new Map<string, LibraryRuntime>();
  const activeSseResponses = new Map<ServerResponse, string>();

  let boundPort = requestedPort;

  async function resolveRuntime(libraryId: string): Promise<LibraryRuntime> {
    const registry = await loadLibraryRegistry(home);
    const entry = registry.libraries.find((item) => item.id === libraryId);
    if (!entry) {
      throw new FaFaError("PROJECT_NOT_FOUND", `Library "${libraryId}" is not registered`);
    }
    const existing = runtimes.get(libraryId);
    if (existing) {
      existing.entry = entry;
      return existing;
    }
    const runtime = new LibraryRuntime(entry, home, dependencies);
    runtimes.set(libraryId, runtime);
    return runtime;
  }

  async function serveStatic(requestPath: string, response: ServerResponse): Promise<void> {
    if (!webDistDir || !(await fileExists(join(webDistDir, "index.html")))) {
      response.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      });
      response.end(fallbackHtmlPage(appVersion));
      return;
    }

    const cleanPath = decodeURIComponent(requestPath).replace(/^\/+/, "");
    const candidate = normalize(join(webDistDir, cleanPath || "index.html"));
    const rel = relative(webDistDir, candidate);
    const safeCandidate =
      rel && !rel.startsWith("..") && !rel.startsWith("/") ? candidate : join(webDistDir, "index.html");

    let targetFile = safeCandidate;
    try {
      const info = await stat(targetFile);
      if (info.isDirectory()) {
        targetFile = join(webDistDir, "index.html");
      }
    } catch {
      targetFile = join(webDistDir, "index.html");
    }

    const ext = extname(targetFile).toLowerCase();
    const contentType = STATIC_MIME_TYPES[ext] ?? "application/octet-stream";
    const isHashedAsset = targetFile.includes(`${join(webDistDir, "assets")}`);
    const bytes = await readFile(targetFile);
    response.writeHead(200, {
      "content-type": contentType,
      "cache-control": isHashedAsset ? "public, max-age=31536000, immutable" : "no-store",
      "x-content-type-options": "nosniff",
    });
    response.end(bytes);
  }

  async function handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const method = (request.method ?? "GET").toUpperCase();
    if (!isValidHostHeader(request.headers.host, boundPort)) {
      sendJson(response, 403, {
        ok: false,
        error: { code: "FORBIDDEN_HOST", message: "Rejected request with untrusted Host header" },
      });
      return;
    }

    const url = new URL(request.url ?? "/", `http://${host}:${boundPort}`);
    const pathname = url.pathname;

    // Public health endpoint (no sensitive info)
    if (method === "GET" && pathname === "/api/health") {
      sendJson(response, 200, {
        ok: true,
        data: {
          status: "ok",
          version: appVersion,
          pid: process.pid,
          instanceId,
          host,
          port: boundPort,
        },
      });
      return;
    }

    // All /api/* endpoints enforce same-origin/Sec-Fetch-Site and CSRF headers on write methods
    if (pathname.startsWith("/api/")) {
      if (isWriteMethod(method)) {
        if (!isValidWriteSecurityHeaders(request, boundPort)) {
          sendJson(response, 403, {
            ok: false,
            error: { code: "FORBIDDEN_ORIGIN", message: "Cross-origin or missing CSRF header rejected" },
          });
          return;
        }
      } else if (!isValidSameSiteHeaders(request, boundPort)) {
        sendJson(response, 403, {
          ok: false,
          error: { code: "FORBIDDEN_ORIGIN", message: "Cross-origin API request rejected" },
        });
        return;
      }

      // Bootstrap payload
      if (method === "GET" && pathname === "/api/bootstrap") {
        const locale = resolveLocaleParam(url);
        const [libraries, userConfig] = await Promise.all([
          listRegisteredLibraries(home),
          loadUserConfig(home),
        ]);
        const publicConfig = toPublicUserConfig(userConfig);
        sendJson(response, 200, {
          ok: true,
          data: {
            version: appVersion,
            locale,
            home,
            lastActiveLibraryId: libraries.lastActiveLibraryId ?? null,
            libraries: libraries.libraries,
            accounts: {
              defaultAccount: publicConfig.defaultAccount ?? null,
              items: publicConfig.accounts,
            },
            presets: listPresetsForLocale(locale),
          },
        });
        return;
      }

      // Local directory browser
      if (method === "GET" && pathname === "/api/fs/browse") {
        const targetPath = url.searchParams.get("path") ?? undefined;
        const includeHidden = url.searchParams.get("includeHidden") === "true";
        const result = await browseLocalDirectories(targetPath, { includeHidden });
        sendJson(response, 200, { ok: true, data: result });
        return;
      }

      // Libraries registry endpoints
      if (method === "GET" && pathname === "/api/libraries") {
        const result = await listRegisteredLibraries(home);
        sendJson(response, 200, { ok: true, data: result });
        return;
      }

      if (method === "POST" && pathname === "/api/libraries") {
        const body = await readJsonBody(request);
        const root = typeof body.root === "string" ? body.root.trim() : "";
        if (!root) {
          throw new FaFaError("CONFIG_INVALID", "Library root path is required");
        }
        const registered = await registerLibrary(
          {
            root,
            ...(typeof body.name === "string" && body.name.trim() ? { name: body.name.trim() } : {}),
            initialize: Boolean(body.initialize),
          },
          home,
        );
        sendJson(response, 200, {
          ok: true,
          data: {
            library: registered.library,
            lastActiveLibraryId: registered.registry.lastActiveLibraryId ?? null,
          },
        });
        return;
      }

      // SSE event stream for a specific library
      if (method === "GET" && pathname === "/api/events") {
        const libraryId = url.searchParams.get("libraryId")?.trim() ?? "";
        if (!libraryId) {
          throw new FaFaError("CONFIG_INVALID", "Query parameter libraryId is required for SSE stream");
        }
        const runtime = await resolveRuntime(libraryId);
        response.writeHead(200, {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          connection: "keep-alive",
          "x-accel-buffering": "no",
        });
        activeSseResponses.set(response, libraryId);

        let closed = false;
        let heartbeat: ReturnType<typeof setInterval> | null = null;
        const writeEvent = (eventPayload: unknown) => {
          if (closed || response.writableEnded) return;
          response.write(`data: ${JSON.stringify(eventPayload)}\n\n`);
        };

        const unsubscribe = runtime.subscribe((event) => {
          writeEvent(event);
        });
        const cleanup = () => {
          if (closed) return;
          closed = true;
          if (heartbeat) {
            clearInterval(heartbeat);
            heartbeat = null;
          }
          unsubscribe();
          activeSseResponses.delete(response);
        };
        request.on("close", cleanup);
        response.on("close", cleanup);

        await runtime.ensureWatching();
        if (closed || response.writableEnded) {
          cleanup();
          return;
        }
        writeEvent({
          type: "connected",
          libraryId,
          timestamp: new Date().toISOString(),
        });
        heartbeat = setInterval(() => {
          if (!closed && !response.writableEnded) response.write(": heartbeat\n\n");
        }, 25_000);
        return;
      }

      // Library-scoped endpoints: /api/libraries/:libraryId(/...)
      const libraryMatch = pathname.match(/^\/api\/libraries\/([^/]+)(?:\/(.*))?$/);
      if (libraryMatch) {
        const libraryId = decodeURIComponent(libraryMatch[1] ?? "");
        const subroute = libraryMatch[2] ?? "";

        if (method === "DELETE" && subroute === "") {
          const updated = await removeRegisteredLibrary(libraryId, home);
          const runtime = runtimes.get(libraryId);
          if (runtime) {
            runtime.emit({
              type: "library.removed",
              libraryId,
              timestamp: new Date().toISOString(),
            });
            runtime.close();
            runtimes.delete(libraryId);
          }
          for (const [sseResponse, sseLibraryId] of activeSseResponses.entries()) {
            if (sseLibraryId === libraryId) {
              sseResponse.end();
              activeSseResponses.delete(sseResponse);
            }
          }
          sendJson(response, 200, {
            ok: true,
            data: {
              removedId: libraryId,
              lastActiveLibraryId: updated.lastActiveLibraryId ?? null,
            },
          });
          return;
        }

        if (method === "GET" && (subroute === "" || subroute === "articles")) {
          const runtime = await resolveRuntime(libraryId);
          const snapshot = await runtime.getSnapshot();
          sendJson(response, 200, { ok: true, data: snapshot });
          return;
        }

        if (method === "POST" && subroute === "refresh") {
          const runtime = await resolveRuntime(libraryId);
          runtime.invalidateService();
          const snapshot = await runtime.getSnapshot();
          sendJson(response, 200, { ok: true, data: snapshot });
          return;
        }

        if (method === "GET" && subroute === "preview") {
          const articlePath = url.searchParams.get("path")?.trim() ?? "";
          if (!articlePath) throw new FaFaError("ARTICLE_NOT_FOUND", "Query parameter path is required");
          const bypassCache = url.searchParams.get("fresh") === "1";
          const locale = resolveLocaleParam(url);
          const runtime = await resolveRuntime(libraryId);
          const preview = await runtime.buildPreview(articlePath, locale, { bypassCache });
          sendJson(response, 200, { ok: true, data: preview });
          return;
        }

        if (method === "POST" && subroute === "check") {
          const body = await readJsonBody(request);
          const articlePath = typeof body.articlePath === "string" ? body.articlePath.trim() : "";
          if (!articlePath) throw new FaFaError("ARTICLE_NOT_FOUND", "articlePath is required");
          const runtime = await resolveRuntime(libraryId);
          const result = await runtime.checkArticle(articlePath);
          sendJson(response, 200, { ok: true, data: result });
          return;
        }

        if (method === "PATCH" && subroute === "defaults") {
          const body = await readJsonBody(request);
          const locale = resolveLocaleParam(url, body);
          const runtime = await resolveRuntime(libraryId);
          const snapshot = await runtime.setProjectDefaults({
            ...(typeof body.theme === "string" ? { theme: body.theme } : {}),
            ...(typeof body.codeTheme === "string" ? { codeTheme: body.codeTheme } : {}),
            ...(typeof body.imageCaption === "string" ? { imageCaption: body.imageCaption } : {}),
            locale,
          });
          sendJson(response, 200, { ok: true, data: snapshot });
          return;
        }

        if (method === "PATCH" && subroute === "article-options") {
          const body = await readJsonBody(request);
          const articlePath = typeof body.articlePath === "string" ? body.articlePath.trim() : "";
          const field = body.field;
          if (!articlePath) throw new FaFaError("ARTICLE_NOT_FOUND", "articlePath is required");
          if (field !== "theme" && field !== "codeTheme" && field !== "imageCaption") {
            throw new FaFaError("CONFIG_INVALID", "field must be theme, codeTheme, or imageCaption");
          }
          const value = body.value === null ? null : typeof body.value === "string" ? body.value : undefined;
          if (value === undefined) {
            throw new FaFaError("CONFIG_INVALID", "value must be a string or null");
          }
          const locale = resolveLocaleParam(url, body);
          const runtime = await resolveRuntime(libraryId);
          const preview = await runtime.setArticleOption({
            articlePath,
            field: field as ArticleStyleField,
            value,
            locale,
          });
          sendJson(response, 200, { ok: true, data: preview });
          return;
        }

        if (method === "POST" && subroute === "export") {
          const body = await readJsonBody(request);
          const articlePath = typeof body.articlePath === "string" ? body.articlePath.trim() : "";
          if (!articlePath) throw new FaFaError("ARTICLE_NOT_FOUND", "articlePath is required");
          const rawFormat = body.format === undefined ? "html" : body.format;
          if (typeof rawFormat !== "string" || !(EXPORT_FORMATS as readonly string[]).includes(rawFormat)) {
            throw new FaFaError("CONFIG_INVALID", `Unsupported export format: ${String(rawFormat)}`);
          }
          const format = rawFormat as ExportFormat;
          const rawAppearance = body.appearance === undefined ? "day" : body.appearance;
          if (
            typeof rawAppearance !== "string" ||
            !(EXPORT_APPEARANCES as readonly string[]).includes(rawAppearance)
          ) {
            throw new FaFaError("CONFIG_INVALID", `Unsupported export appearance: ${String(rawAppearance)}`);
          }
          const appearance = rawAppearance as ExportAppearance;
          const browserPath =
            typeof body.browserPath === "string" && body.browserPath.trim()
              ? body.browserPath.trim()
              : undefined;
          const saveToDisk = body.saveToDisk === true;
          const runtime = await resolveRuntime(libraryId);
          const exported = await runtime.exportArticle({
            articlePath,
            format,
            appearance,
            ...(browserPath ? { browserPath } : {}),
            saveToDisk,
          });
          sendJson(response, 200, { ok: true, data: exported });
          return;
        }

        if (method === "POST" && subroute === "draft/plan") {
          const body = await readJsonBody(request);
          const articlePath = typeof body.articlePath === "string" ? body.articlePath.trim() : "";
          if (!articlePath) throw new FaFaError("ARTICLE_NOT_FOUND", "articlePath is required");
          const accountId =
            typeof body.accountId === "string" && body.accountId.trim() ? body.accountId.trim() : undefined;
          const runtime = await resolveRuntime(libraryId);
          const plan = await runtime.planDraft({
            articlePath,
            ...(accountId ? { accountId } : {}),
          });
          sendJson(response, 200, { ok: true, data: plan });
          return;
        }

        if (method === "POST" && subroute === "draft/push") {
          const body = await readJsonBody(request);
          const articlePath = typeof body.articlePath === "string" ? body.articlePath.trim() : "";
          if (!articlePath) throw new FaFaError("ARTICLE_NOT_FOUND", "articlePath is required");
          const accountId =
            typeof body.accountId === "string" && body.accountId.trim() ? body.accountId.trim() : undefined;
          const expectedBuildHash =
            typeof body.expectedBuildHash === "string" ? body.expectedBuildHash.trim() : "";
          const expectedAppId =
            typeof body.expectedAppId === "string" && body.expectedAppId.trim()
              ? body.expectedAppId.trim()
              : undefined;
          const expectedAction =
            body.expectedAction === "create" || body.expectedAction === "update"
              ? body.expectedAction
              : undefined;
          const confirmed = body.confirmed === true;
          const runtime = await resolveRuntime(libraryId);
          const receipt = await runtime.pushDraft({
            articlePath,
            ...(accountId ? { accountId } : {}),
            expectedBuildHash,
            ...(expectedAppId ? { expectedAppId } : {}),
            ...(expectedAction ? { expectedAction } : {}),
            confirmed,
          });
          sendJson(response, 200, { ok: true, data: receipt });
          return;
        }

        if (method === "GET" && subroute === "operations") {
          const limitRaw = Number(url.searchParams.get("limit") ?? "50");
          const limit = Number.isFinite(limitRaw) ? limitRaw : 50;
          const runtime = await resolveRuntime(libraryId);
          const operations = await runtime.listOperations(limit);
          sendJson(response, 200, { ok: true, data: { operations } });
          return;
        }
      }

      // Browser runtime endpoints (lazy, only invoked when exporting)
      if (method === "GET" && pathname === "/api/browser/status") {
        const browserPath = url.searchParams.get("browserPath")?.trim() || undefined;
        const status = await inspectBrowserForWeb(home, dependencies, browserPath);
        sendJson(response, 200, { ok: true, data: formatBrowserStatus(status) });
        return;
      }

      if (method === "POST" && pathname === "/api/browser/install") {
        const status = await installBrowserForWeb(home, dependencies);
        sendJson(response, 200, {
          ok: true,
          data: {
            status: "installed",
            browser: formatBrowserStatus(status),
          },
        });
        return;
      }

      // Account endpoints
      if (method === "GET" && pathname === "/api/accounts") {
        const publicConfig = toPublicUserConfig(await loadUserConfig(home));
        sendJson(response, 200, {
          ok: true,
          data: {
            defaultAccount: publicConfig.defaultAccount ?? null,
            items: publicConfig.accounts,
          },
        });
        return;
      }

      if (method === "POST" && pathname === "/api/accounts") {
        const body = await readJsonBody(request);
        const id = typeof body.id === "string" ? body.id.trim() : "";
        const name = typeof body.name === "string" ? body.name.trim() : "";
        const appId = typeof body.appId === "string" ? body.appId.trim() : "";
        const appSecret =
          typeof body.appSecret === "string" && body.appSecret.trim() ? body.appSecret.trim() : undefined;
        if (!id || !name || !appId) {
          throw new FaFaError("CONFIG_INVALID", "Account id, name, and appId are required");
        }
        const updated = await upsertAccount(
          {
            id,
            name,
            appId,
            platform: "wechat",
            test: Boolean(body.test),
            ...(appSecret ? { appSecret } : {}),
          },
          home,
        );
        const publicConfig = toPublicUserConfig(updated);
        sendJson(response, 200, {
          ok: true,
          data: {
            defaultAccount: publicConfig.defaultAccount ?? null,
            items: publicConfig.accounts,
          },
        });
        return;
      }

      const accountMatch = pathname.match(/^\/api\/accounts\/([^/]+)(?:\/(.*))?$/);
      if (accountMatch) {
        const accountId = decodeURIComponent(accountMatch[1] ?? "");
        const subroute = accountMatch[2] ?? "";

        if (method === "DELETE" && subroute === "") {
          const updated = await removeAccount(accountId, home);
          const publicConfig = toPublicUserConfig(updated);
          sendJson(response, 200, {
            ok: true,
            data: {
              defaultAccount: publicConfig.defaultAccount ?? null,
              items: publicConfig.accounts,
            },
          });
          return;
        }

        if (method === "POST" && subroute === "probe") {
          const [config, credential] = await Promise.all([
            loadUserConfig(home),
            resolveWechatCredential(accountId, home),
          ]);
          const account = config.accounts.find((item) => item.id === accountId);
          const client = dependencies.createWechatClient
            ? dependencies.createWechatClient(home)
            : createDefaultWechatClient(home);
          const probe = await client.probeDraftCapability(credential);
          const payload: WebProbeAccountPayload = {
            accountId,
            name: account?.name ?? accountId,
            checkedAt: probe.checkedAt,
            ok: probe.ok,
          };
          sendJson(response, 200, { ok: true, data: payload });
          return;
        }
      }

      sendJson(response, 404, {
        ok: false,
        error: { code: "NOT_FOUND", message: `Unknown API endpoint: ${method} ${pathname}` },
      });
      return;
    }

    if (method !== "GET" && method !== "HEAD") {
      sendJson(response, 405, {
        ok: false,
        error: { code: "METHOD_NOT_ALLOWED", message: `Method ${method} not allowed` },
      });
      return;
    }

    await serveStatic(pathname, response);
  }

  const server: Server = createServer((request, response) => {
    void handleRequest(request, response).catch((error) => {
      if (!response.headersSent) {
        sendError(response, error);
      } else {
        response.end();
      }
    });
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    const onError = (error: Error) => {
      server.off("listening", onListening);
      rejectListen(error);
    };
    const onListening = () => {
      server.off("error", onError);
      resolveListen();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(requestedPort, host);
  });

  const address = server.address() as AddressInfo | null;
  boundPort = address?.port ?? requestedPort;
  const url = `http://${host}:${boundPort}`;

  if (options.writeDaemonState) {
    try {
      await writeDaemonState(
        {
          version: 1,
          pid: process.pid,
          host,
          port: boundPort,
          startedAt: new Date().toISOString(),
          appVersion,
          instanceId,
        },
        home,
      );
    } catch (error) {
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
      throw error;
    }
  }

  return {
    host,
    port: boundPort,
    url,
    home,
    issueLaunchUrl: (target?: string | WorkbenchUrlTarget) => {
      if (typeof target === "string") {
        return buildWorkbenchUrl(url, { libraryId: target });
      }
      return buildWorkbenchUrl(url, target);
    },
    close: async () => {
      for (const sse of activeSseResponses.keys()) {
        sse.end();
      }
      activeSseResponses.clear();
      for (const runtime of runtimes.values()) {
        runtime.close();
      }
      runtimes.clear();
      await new Promise<void>((resolveClose) => {
        server.close(() => resolveClose());
      });
      if (options.writeDaemonState) {
        await clearDaemonState(process.pid, home);
      }
    },
  };
}
