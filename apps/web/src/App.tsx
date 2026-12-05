import type { SupportedLocale } from "@fafa/i18n";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api, subscribeLibraryEvents } from "./api";
import { AccountsModal } from "./components/AccountsModal";
import { ArticleSidebar } from "./components/ArticleSidebar";
import { InspectorDrawer } from "./components/InspectorDrawer";
import { LibraryModal } from "./components/LibraryModal";
import { OperationsModal } from "./components/OperationsModal";
import { PreviewStage } from "./components/PreviewStage";
import { UnlockScreen } from "./components/UnlockScreen";
import { createWebTranslator, loadSavedLocale, saveLocale } from "./i18n";
import type { BootstrapData, ExportAppearance, LibrarySnapshot, PreviewData, PreviewDevice } from "./types";

function parseLocationRoute(): { libraryId: string | null; articlePath: string | null } {
  const match = globalThis.location.pathname.match(/^\/libraries\/([^/]+)/);
  const libraryId = match?.[1] ? decodeURIComponent(match[1]) : null;
  const params = new URLSearchParams(globalThis.location.search);
  const articlePath = params.get("article") || null;
  return { libraryId, articlePath };
}

function syncLocationRoute(libraryId: string | null, articlePath: string | null): void {
  const nextPath = libraryId ? `/libraries/${encodeURIComponent(libraryId)}` : "/";
  const params = new URLSearchParams();
  if (libraryId && articlePath) {
    params.set("article", articlePath);
  }
  const search = params.toString();
  const nextUrl = search ? `${nextPath}?${search}` : nextPath;
  if (`${globalThis.location.pathname}${globalThis.location.search}` !== nextUrl) {
    globalThis.history.replaceState(null, "", nextUrl);
  }
}

async function copyWechatRichHtml(html: string): Promise<void> {
  if (navigator.clipboard && typeof ClipboardItem !== "undefined") {
    const htmlBlob = new Blob([html], { type: "text/html" });
    const plainText = new DOMParser().parseFromString(html, "text/html").body.innerText;
    const textBlob = new Blob([plainText], { type: "text/plain" });
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": htmlBlob,
        "text/plain": textBlob,
      }),
    ]);
    return;
  }
  await navigator.clipboard.writeText(html);
}

export function App() {
  const [locale, setLocale] = useState<SupportedLocale>(() => loadSavedLocale());
  const t = useMemo(() => createWebTranslator(locale), [locale]);

  const [authState, setAuthState] = useState<"checking" | "authenticated" | "locked">("checking");
  const [bootstrap, setBootstrap] = useState<BootstrapData | null>(null);
  const [activeLibraryId, setActiveLibraryId] = useState<string | null>(() => parseLocationRoute().libraryId);
  const [snapshot, setSnapshot] = useState<LibrarySnapshot | null>(null);
  const [selectedArticlePath, setSelectedArticlePath] = useState<string | null>(
    () => parseLocationRoute().articlePath,
  );
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [device, setDevice] = useState<PreviewDevice>("desktop");
  const [appearance, setAppearance] = useState<ExportAppearance>("day");
  const [syncStatus, setSyncStatus] = useState<"connecting" | "connected" | "disconnected">("connecting");
  const [lastSyncedTime, setLastSyncedTime] = useState<string | null>(null);
  const [showSidebar, setShowSidebar] = useState(true);
  const [showInspector, setShowInspector] = useState(true);
  const [modal, setModal] = useState<"libraries" | "accounts" | "operations" | null>(null);
  const [toast, setToast] = useState<{ tone: "success" | "danger" | "neutral"; text: string } | null>(null);

  const selectedArticleRef = useRef<string | null>(selectedArticlePath);
  selectedArticleRef.current = selectedArticlePath;
  const activeLibraryIdRef = useRef<string | null>(activeLibraryId);
  activeLibraryIdRef.current = activeLibraryId;
  const librariesRef = useRef(bootstrap?.libraries ?? []);
  librariesRef.current = bootstrap?.libraries ?? [];
  const localeRef = useRef<SupportedLocale>(locale);
  localeRef.current = locale;

  const showToast = useCallback((tone: "success" | "danger" | "neutral", text: string) => {
    setToast({ tone, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dataset.fafaAppearance = appearance;
    const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeMeta) themeMeta.content = appearance === "night" ? "#0f1218" : "#f6f7f9";
  }, [locale, appearance]);

  const loadBootstrap = useCallback(
    async (preferredLibraryId?: string | null) => {
      try {
        const data = await api.bootstrap(localeRef.current);
        setBootstrap(data);
        setAuthState("authenticated");

        const route = parseLocationRoute();
        const candidateId =
          preferredLibraryId !== undefined
            ? preferredLibraryId
            : (route.libraryId ?? activeLibraryIdRef.current ?? data.lastActiveLibraryId);
        const validId =
          candidateId && data.libraries.some((lib) => lib.id === candidateId)
            ? candidateId
            : (data.libraries[0]?.id ?? null);
        setActiveLibraryId(validId);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthState("locked");
          return;
        }
        showToast("danger", err instanceof Error ? err.message : String(err));
      }
    },
    [showToast],
  );

  // Initial auth check + bootstrap
  useEffect(() => {
    void (async () => {
      try {
        const status = await api.authStatus();
        if (!status.authenticated) {
          setAuthState("locked");
          return;
        }
        await loadBootstrap();
      } catch (err) {
        showToast("danger", err instanceof Error ? err.message : String(err));
      }
    })();
  }, [loadBootstrap, showToast]);

  // Re-fetch presets when UI language toggles
  useEffect(() => {
    if (authState !== "authenticated") return;
    api
      .bootstrap(locale)
      .then((data) => setBootstrap(data))
      .catch(() => {});
  }, [locale, authState]);

  const loadPreview = useCallback(async (libraryId: string, articlePath: string, fresh = false) => {
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const data = await api.getPreview(libraryId, articlePath, localeRef.current, fresh);
      if (selectedArticleRef.current === articlePath) {
        setPreview(data);
      }
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : String(err));
    } finally {
      setPreviewLoading(false);
    }
  }, []);

  const loadLibrary = useCallback(
    async (libraryId: string, preserveArticle = true) => {
      try {
        const snap = await api.getLibraryArticles(libraryId);
        setSnapshot(snap);
        const currentSelected = preserveArticle ? selectedArticleRef.current : null;
        const stillExists = currentSelected && snap.articles.some((item) => item.path === currentSelected);
        const nextArticle = stillExists ? currentSelected : (snap.articles[0]?.path ?? null);
        setSelectedArticlePath(nextArticle);
        syncLocationRoute(libraryId, nextArticle);
        if (nextArticle) {
          await loadPreview(libraryId, nextArticle, false);
        } else {
          setPreview(null);
        }
      } catch (err) {
        setSnapshot(null);
        setPreview(null);
        setPreviewError(err instanceof Error ? err.message : String(err));
      }
    },
    [loadPreview],
  );

  // Load active library & subscribe to SSE file watcher
  useEffect(() => {
    if (authState !== "authenticated") return;
    if (!activeLibraryId) {
      setSnapshot(null);
      setSelectedArticlePath(null);
      setPreview(null);
      syncLocationRoute(null, null);
      return;
    }

    const activeMeta = librariesRef.current.find((lib) => lib.id === activeLibraryId);
    if (activeMeta && (!activeMeta.exists || !activeMeta.hasConfig)) {
      setSnapshot(null);
      setPreview(null);
      return;
    }

    void loadLibrary(activeLibraryId, true);
    setSyncStatus("connecting");

    const unsubscribe = subscribeLibraryEvents(activeLibraryId, {
      onEvent(event) {
        if (event.type === "connected") {
          setSyncStatus("connected");
          return;
        }
        if (event.type === "library.removed") {
          void loadBootstrap(null);
          return;
        }
        if (event.type === "config.changed") {
          setLastSyncedTime(new Date().toLocaleTimeString());
          void loadLibrary(activeLibraryId, true);
          return;
        }
        if (event.type === "articles.changed") {
          setLastSyncedTime(new Date().toLocaleTimeString());
          void api
            .getLibraryArticles(activeLibraryId)
            .then((snap) => setSnapshot(snap))
            .catch(() => {});
          return;
        }
        if (event.type === "article.updated") {
          setLastSyncedTime(new Date().toLocaleTimeString());
          const currentPath = selectedArticleRef.current;
          if (currentPath && (event.invalidateAll || event.paths.includes(currentPath))) {
            void loadPreview(activeLibraryId, currentPath, true);
          }
        }
      },
      onError() {
        setSyncStatus("disconnected");
      },
    });

    return () => {
      unsubscribe();
    };
  }, [activeLibraryId, authState, loadBootstrap, loadLibrary, loadPreview]);

  function handleSelectLibrary(libraryId: string) {
    if (libraryId === activeLibraryId) return;
    setSelectedArticlePath(null);
    setPreview(null);
    setPreviewError(null);
    setActiveLibraryId(libraryId);
  }

  function handleSelectArticle(articlePath: string) {
    if (!activeLibraryId) return;
    setSelectedArticlePath(articlePath);
    syncLocationRoute(activeLibraryId, articlePath);
    void loadPreview(activeLibraryId, articlePath, false);
  }

  async function handleManualRefresh() {
    if (!activeLibraryId) {
      await loadBootstrap();
      return;
    }
    try {
      const snap = await api.refreshLibrary(activeLibraryId);
      setSnapshot(snap);
      const current = selectedArticleRef.current;
      const target =
        current && snap.articles.some((a) => a.path === current) ? current : (snap.articles[0]?.path ?? null);
      setSelectedArticlePath(target);
      if (target) {
        await loadPreview(activeLibraryId, target, true);
      }
      setLastSyncedTime(new Date().toLocaleTimeString());
    } catch (err) {
      showToast("danger", err instanceof Error ? err.message : String(err));
    }
  }

  async function handleCopyWechat() {
    if (!preview) return;
    try {
      await copyWechatRichHtml(preview.wechatHtml);
      showToast("success", t("preview.copied"));
    } catch (err) {
      showToast(
        "danger",
        t("preview.copyFailed", { message: err instanceof Error ? err.message : String(err) }),
      );
    }
  }

  function toggleLocale() {
    const next: SupportedLocale = locale === "zh-CN" ? "en" : "zh-CN";
    setLocale(next);
    saveLocale(next);
    if (activeLibraryId && selectedArticleRef.current) {
      localeRef.current = next;
      void loadPreview(activeLibraryId, selectedArticleRef.current, true);
    }
  }

  if (authState === "checking") {
    return (
      <div className="boot-loading">
        <div className="spinner" />
        <span>{t("common.loading")}</span>
      </div>
    );
  }

  if (authState === "locked") {
    return <UnlockScreen t={t} onUnlocked={() => void loadBootstrap()} />;
  }

  const activeLibraryMeta = bootstrap?.libraries.find((lib) => lib.id === activeLibraryId) ?? null;

  return (
    <div className="workbench">
      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className={`btn btn-ghost btn-sm${showSidebar ? " is-active" : ""}`}
            onClick={() => setShowSidebar((prev) => !prev)}
            title={t("nav.sidebar")}
          >
            ☰
          </button>
          <div className="brand">
            <img src="/icon.svg" alt="" width={22} height={22} />
            <span>{t("app.name")}</span>
          </div>

          <div className="library-switcher">
            <select
              className="select select-sm"
              aria-label={t("nav.selectLibrary")}
              value={activeLibraryId ?? ""}
              onChange={(e) => {
                if (e.target.value === "__manage__") {
                  setModal("libraries");
                  return;
                }
                handleSelectLibrary(e.target.value);
              }}
            >
              {bootstrap?.libraries.length === 0 ? <option value="">{t("library.emptyTitle")}</option> : null}
              {bootstrap?.libraries.map((lib) => (
                <option key={lib.id} value={lib.id}>
                  {lib.name}
                </option>
              ))}
              <option value="__manage__">+ {t("nav.manageLibraries")}...</option>
            </select>
            <button type="button" className="btn btn-sm" onClick={() => setModal("libraries")}>
              {t("nav.libraries")}
            </button>
          </div>
        </div>

        <div className="topbar-center">
          <fieldset className="segmented" aria-label="Viewport">
            <button
              type="button"
              className="seg-btn"
              aria-pressed={device === "desktop"}
              onClick={() => setDevice("desktop")}
            >
              {t("preview.desktop")}
            </button>
            <button
              type="button"
              className="seg-btn"
              aria-pressed={device === "mobile"}
              onClick={() => setDevice("mobile")}
            >
              {t("preview.mobile")}
            </button>
          </fieldset>

          <fieldset className="segmented" aria-label="Appearance">
            <button
              type="button"
              className="seg-btn"
              aria-pressed={appearance === "day"}
              onClick={() => setAppearance("day")}
            >
              {t("preview.day")}
            </button>
            <button
              type="button"
              className="seg-btn"
              aria-pressed={appearance === "night"}
              onClick={() => setAppearance("night")}
            >
              {t("preview.night")}
            </button>
          </fieldset>

          {preview ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleCopyWechat()}>
              {t("preview.copyWechat")}
            </button>
          ) : null}
        </div>

        <div className="topbar-right">
          {activeLibraryId ? (
            <span className={`sync-badge sync-${syncStatus}`} title={lastSyncedTime ?? undefined}>
              <span className="sync-dot" />
              {lastSyncedTime && syncStatus === "connected"
                ? t("sync.syncedAt", { time: lastSyncedTime })
                : syncStatus === "connected"
                  ? t("sync.connected")
                  : syncStatus === "connecting"
                    ? t("sync.connecting")
                    : t("sync.disconnected")}
            </span>
          ) : null}

          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleManualRefresh()}>
            {t("nav.refresh")}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setModal("accounts")}>
            {t("nav.accounts")}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={toggleLocale}
            title={t("nav.language")}
          >
            {locale === "zh-CN" ? "EN" : "中文"}
          </button>
          <button
            type="button"
            className={`btn btn-ghost btn-sm${showInspector ? " is-active" : ""}`}
            onClick={() => setShowInspector((prev) => !prev)}
          >
            {t("nav.inspector")}
          </button>
        </div>
      </header>

      {toast ? <output className={`toast toast-${toast.tone}`}>{toast.text}</output> : null}

      <div className="workspace-body">
        {!bootstrap || bootstrap.libraries.length === 0 ? (
          <main className="empty-workbench">
            <div className="empty-workbench-card">
              <img src="/icon.svg" alt="" width={48} height={48} />
              <h1>{t("library.emptyTitle")}</h1>
              <p>{t("library.emptyDescription")}</p>
              <button type="button" className="btn btn-primary" onClick={() => setModal("libraries")}>
                {t("nav.addLibrary")}
              </button>
            </div>
          </main>
        ) : activeLibraryMeta && (!activeLibraryMeta.exists || !activeLibraryMeta.hasConfig) ? (
          <main className="empty-workbench">
            <div className="empty-workbench-card">
              <h1>{t("library.missingTitle")}</h1>
              <p>{t("library.missingDescription", { root: activeLibraryMeta.root })}</p>
              <button type="button" className="btn btn-primary" onClick={() => setModal("libraries")}>
                {t("nav.manageLibraries")}
              </button>
            </div>
          </main>
        ) : snapshot ? (
          <>
            {showSidebar ? (
              <ArticleSidebar
                t={t}
                snapshot={snapshot}
                selectedArticlePath={selectedArticlePath}
                onSelectArticle={handleSelectArticle}
                onOpenOperations={() => setModal("operations")}
              />
            ) : null}

            <PreviewStage
              t={t}
              preview={preview}
              loading={previewLoading}
              device={device}
              appearance={appearance}
              error={previewError}
            />

            {showInspector ? (
              <InspectorDrawer
                t={t}
                locale={locale}
                snapshot={snapshot}
                preview={preview}
                presets={bootstrap.presets}
                accounts={bootstrap.accounts}
                appearance={appearance}
                onPreviewUpdated={(nextPreview) => setPreview(nextPreview)}
                onSnapshotUpdated={(nextSnap) => {
                  setSnapshot(nextSnap);
                  if (selectedArticleRef.current) {
                    void loadPreview(nextSnap.library.id, selectedArticleRef.current, true);
                  }
                }}
                onToast={showToast}
              />
            ) : null}
          </>
        ) : (
          <div className="boot-loading">
            <div className="spinner" />
            <span>{t("common.loading")}</span>
          </div>
        )}
      </div>

      {modal === "libraries" && bootstrap ? (
        <LibraryModal
          t={t}
          libraries={bootstrap.libraries}
          activeLibraryId={activeLibraryId}
          onClose={() => setModal(null)}
          onSelectLibrary={handleSelectLibrary}
          onLibrariesChanged={async (nextActiveId) => {
            await loadBootstrap(nextActiveId);
          }}
        />
      ) : null}

      {modal === "accounts" && bootstrap ? (
        <AccountsModal
          t={t}
          accounts={bootstrap.accounts}
          onClose={() => setModal(null)}
          onAccountsUpdated={(nextAccounts) =>
            setBootstrap((prev) => (prev ? { ...prev, accounts: nextAccounts } : prev))
          }
        />
      ) : null}

      {modal === "operations" && snapshot ? (
        <OperationsModal
          t={t}
          libraryId={snapshot.library.id}
          libraryName={snapshot.library.name}
          onClose={() => setModal(null)}
        />
      ) : null}
    </div>
  );
}
