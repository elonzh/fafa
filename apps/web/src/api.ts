import type { SupportedLocale } from "@fafa/i18n";
import type {
  AccountSummary,
  BootstrapData,
  CheckData,
  DirectoryBrowseResult,
  DraftPlanData,
  DraftPushData,
  ExportAppearance,
  ExportData,
  ExportFormat,
  LibrarySnapshot,
  LibrarySummary,
  OperationSummary,
  PreviewData,
  WatchEvent,
} from "./types";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

interface Envelope<T> {
  ok: boolean;
  data?: T;
  error?: {
    code?: string;
    message?: string;
  };
}

async function requestJson<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {};
  if (method !== "GET" && method !== "HEAD") {
    headers["x-fafa-requested-with"] = "web";
  }
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
  }

  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  const payload = (await response.json().catch(() => ({}))) as Envelope<T>;
  if (!response.ok || !payload.ok) {
    throw new ApiError(
      response.status,
      payload.error?.code ?? "REQUEST_FAILED",
      payload.error?.message ?? `HTTP ${response.status}`,
    );
  }
  return payload.data as T;
}

export const api = {
  authStatus() {
    return requestJson<{ authenticated: boolean; version: string; host: string; port: number }>(
      "/api/auth/status",
    );
  },

  unlock(token: string) {
    return requestJson<{ authenticated: boolean }>("/api/auth/unlock", {
      method: "POST",
      body: { token },
    });
  },

  bootstrap(locale: SupportedLocale) {
    return requestJson<BootstrapData>(`/api/bootstrap?locale=${encodeURIComponent(locale)}`);
  },

  browseDirectories(path?: string) {
    const query = path ? `?path=${encodeURIComponent(path)}` : "";
    return requestJson<DirectoryBrowseResult>(`/api/fs/browse${query}`);
  },

  registerLibrary(input: { root: string; name?: string; initialize?: boolean }) {
    return requestJson<{ library: LibrarySummary; lastActiveLibraryId: string | null }>("/api/libraries", {
      method: "POST",
      body: input,
    });
  },

  removeLibrary(libraryId: string) {
    return requestJson<{ removedId: string; lastActiveLibraryId: string | null }>(
      `/api/libraries/${encodeURIComponent(libraryId)}`,
      { method: "DELETE" },
    );
  },

  getLibraryArticles(libraryId: string) {
    return requestJson<LibrarySnapshot>(`/api/libraries/${encodeURIComponent(libraryId)}/articles`);
  },

  refreshLibrary(libraryId: string) {
    return requestJson<LibrarySnapshot>(`/api/libraries/${encodeURIComponent(libraryId)}/refresh`, {
      method: "POST",
    });
  },

  getPreview(libraryId: string, articlePath: string, locale: SupportedLocale, fresh = false) {
    const params = new URLSearchParams({
      path: articlePath,
      locale,
      ...(fresh ? { fresh: "1" } : {}),
    });
    return requestJson<PreviewData>(
      `/api/libraries/${encodeURIComponent(libraryId)}/preview?${params.toString()}`,
    );
  },

  checkArticle(libraryId: string, articlePath: string) {
    return requestJson<CheckData>(`/api/libraries/${encodeURIComponent(libraryId)}/check`, {
      method: "POST",
      body: { articlePath },
    });
  },

  setProjectDefaults(
    libraryId: string,
    patch: { theme?: string; codeTheme?: string; imageCaption?: string; locale: SupportedLocale },
  ) {
    return requestJson<LibrarySnapshot>(`/api/libraries/${encodeURIComponent(libraryId)}/defaults`, {
      method: "PATCH",
      body: patch,
    });
  },

  setArticleOption(
    libraryId: string,
    input: {
      articlePath: string;
      field: "theme" | "codeTheme" | "imageCaption";
      value: string | null;
      locale: SupportedLocale;
    },
  ) {
    return requestJson<PreviewData>(`/api/libraries/${encodeURIComponent(libraryId)}/article-options`, {
      method: "PATCH",
      body: input,
    });
  },

  exportArticle(
    libraryId: string,
    input: {
      articlePath: string;
      format: ExportFormat;
      appearance: ExportAppearance;
      saveToDisk?: boolean;
    },
  ) {
    return requestJson<ExportData>(`/api/libraries/${encodeURIComponent(libraryId)}/export`, {
      method: "POST",
      body: input,
    });
  },

  installBrowser() {
    return requestJson<{ status: "installed"; browser: { available: boolean; source: string } }>(
      "/api/browser/install",
      { method: "POST" },
    );
  },

  planDraft(libraryId: string, input: { articlePath: string; accountId?: string }) {
    return requestJson<DraftPlanData>(`/api/libraries/${encodeURIComponent(libraryId)}/draft/plan`, {
      method: "POST",
      body: input,
    });
  },

  pushDraft(
    libraryId: string,
    input: {
      articlePath: string;
      accountId?: string;
      expectedBuildHash: string;
      confirmed: boolean;
    },
  ) {
    return requestJson<DraftPushData>(`/api/libraries/${encodeURIComponent(libraryId)}/draft/push`, {
      method: "POST",
      body: input,
    });
  },

  listOperations(libraryId: string, limit = 50) {
    return requestJson<{ operations: OperationSummary[] }>(
      `/api/libraries/${encodeURIComponent(libraryId)}/operations?limit=${limit}`,
    );
  },

  upsertAccount(input: { id: string; name: string; appId: string; appSecret?: string; test: boolean }) {
    return requestJson<{ defaultAccount: string | null; items: AccountSummary[] }>("/api/accounts", {
      method: "POST",
      body: input,
    });
  },

  removeAccount(accountId: string) {
    return requestJson<{ defaultAccount: string | null; items: AccountSummary[] }>(
      `/api/accounts/${encodeURIComponent(accountId)}`,
      { method: "DELETE" },
    );
  },

  probeAccount(accountId: string) {
    return requestJson<{ accountId: string; name: string; checkedAt: string; ok: boolean }>(
      `/api/accounts/${encodeURIComponent(accountId)}/probe`,
      { method: "POST" },
    );
  },
};

export function subscribeLibraryEvents(
  libraryId: string,
  handlers: {
    onEvent: (event: WatchEvent) => void;
    onError?: () => void;
  },
): () => void {
  const source = new EventSource(`/api/events?libraryId=${encodeURIComponent(libraryId)}`, {
    withCredentials: true,
  });
  const onMessage = (message: MessageEvent<string>) => {
    try {
      const parsed = JSON.parse(message.data) as WatchEvent;
      handlers.onEvent(parsed);
    } catch {
      // Ignore malformed events.
    }
  };
  const onError = () => {
    handlers.onError?.();
  };
  source.addEventListener("message", onMessage);
  source.addEventListener("error", onError);
  return () => {
    source.removeEventListener("message", onMessage);
    source.removeEventListener("error", onError);
    source.close();
  };
}
