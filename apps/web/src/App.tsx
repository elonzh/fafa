import type { SupportedLocale } from "@fafa/i18n";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import {
  Check,
  Copy,
  FolderOpen,
  FolderPlus,
  Loader2,
  Menu,
  Monitor,
  Moon,
  PanelRight,
  RefreshCw,
  Smartphone,
  Sun,
} from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { api, subscribeLibraryEvents } from "@/api";
import { AccountsModal } from "@/components/AccountsModal";
import { ArticleSidebar } from "@/components/ArticleSidebar";
import { InspectorDrawer, type InspectorTab } from "@/components/InspectorDrawer";
import { LibraryModal } from "@/components/LibraryModal";
import { OperationsModal } from "@/components/OperationsModal";
import { PreviewStage } from "@/components/PreviewStage";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { createWebTranslator, loadSavedLocale, saveLocale } from "@/i18n";
import {
  SIDEBAR_DEFAULT_WIDTH,
  clampSidebarWidth,
  loadSavedSidebarWidth,
  saveSidebarWidth,
} from "@/lib/sidebar-width";
import { cn } from "@/lib/utils";
import type { BootstrapData, ExportAppearance, LibrarySnapshot, PreviewData, PreviewDevice } from "@/types";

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

function parseLibraryIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/libraries\/([^/]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

export function App() {
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();

  const [locale, setLocale] = useState<SupportedLocale>(() => loadSavedLocale());
  const t = useMemo(() => createWebTranslator(locale), [locale]);
  const localeLabel = locale === "zh-CN" ? "EN" : "中文";

  const routeLibraryId = parseLibraryIdFromPath(location.pathname);
  const searchObj = location.search as Record<string, unknown> | undefined;
  const routeArticlePath =
    typeof searchObj?.article === "string" && searchObj.article.length > 0 ? searchObj.article : null;
  const routeTab: InspectorTab = searchObj?.tab === "deliver" ? "deliver" : "style";

  const [device, setDevice] = useState<PreviewDevice>("desktop");
  const [appearance, setAppearance] = useState<ExportAppearance>("day");
  const [syncState, setSyncState] = useState<{
    libraryId: string;
    status: "connecting" | "connected" | "disconnected";
  } | null>(null);
  const [lastSyncedTime, setLastSyncedTime] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() =>
    loadSavedSidebarWidth(typeof window !== "undefined" ? window.innerWidth : undefined),
  );
  const [resizingSidebar, setResizingSidebar] = useState(false);
  const [desktopInspectorOpen, setDesktopInspectorOpen] = useState(true);
  const [drawerInspectorOpen, setDrawerInspectorOpen] = useState(false);
  const [copiedFlash, setCopiedFlash] = useState(false);
  const [modal, setModal] = useState<"libraries" | "accounts" | "operations" | null>(null);
  const [toast, setToast] = useState<{
    tone: "success" | "danger" | "neutral";
    text: string;
  } | null>(null);

  const localeRef = useRef(locale);
  const selectedArticleRef = useRef<string | null>(routeArticlePath);
  const sidebarWidthRef = useRef(sidebarWidth);
  const resizeDragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  useEffect(() => {
    sidebarWidthRef.current = sidebarWidth;
  }, [sidebarWidth]);

  const showToast = useCallback((tone: "success" | "danger" | "neutral", text: string) => {
    setToast({ tone, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    if (!mobileNavOpen && !drawerInspectorOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileNavOpen(false);
        setDrawerInspectorOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileNavOpen, drawerInspectorOpen]);

  useEffect(() => {
    const onResize = () => {
      setSidebarWidth((prev) => clampSidebarWidth(prev, window.innerWidth));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!resizingSidebar) return;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
    };
  }, [resizingSidebar]);

  const handleSidebarResizeStart = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    resizeDragRef.current = {
      startX: event.clientX,
      startWidth: sidebarWidthRef.current,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setResizingSidebar(true);
  }, []);

  const handleSidebarResizeMove = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!resizeDragRef.current) return;
    const nextWidth = clampSidebarWidth(
      resizeDragRef.current.startWidth + (event.clientX - resizeDragRef.current.startX),
      window.innerWidth,
    );
    setSidebarWidth(nextWidth);
  }, []);

  const handleSidebarResizeEnd = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!resizeDragRef.current) return;
    resizeDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setResizingSidebar(false);
    saveSidebarWidth(sidebarWidthRef.current);
  }, []);

  const handleSidebarResizeReset = useCallback(() => {
    setSidebarWidth(SIDEBAR_DEFAULT_WIDTH);
    saveSidebarWidth(SIDEBAR_DEFAULT_WIDTH);
  }, []);

  const handleSidebarResizeKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLButtonElement>) => {
      const step = event.shiftKey ? 40 : 16;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        const next = clampSidebarWidth(sidebarWidthRef.current - step, window.innerWidth);
        setSidebarWidth(next);
        saveSidebarWidth(next);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        const next = clampSidebarWidth(sidebarWidthRef.current + step, window.innerWidth);
        setSidebarWidth(next);
        saveSidebarWidth(next);
      } else if (event.key === "Home") {
        event.preventDefault();
        handleSidebarResizeReset();
      }
    },
    [handleSidebarResizeReset],
  );

  // 1. Bootstrap query
  const bootstrapQuery = useQuery({
    queryKey: ["bootstrap", locale],
    queryFn: () => api.bootstrap(locale),
  });

  const bootstrap = bootstrapQuery.data ?? null;

  // Resolve active library from URL or bootstrap fallback
  const activeLibraryId = useMemo(() => {
    if (!bootstrap) return routeLibraryId;
    if (routeLibraryId && bootstrap.libraries.some((lib) => lib.id === routeLibraryId)) {
      return routeLibraryId;
    }
    if (
      bootstrap.lastActiveLibraryId &&
      bootstrap.libraries.some((lib) => lib.id === bootstrap.lastActiveLibraryId)
    ) {
      return bootstrap.lastActiveLibraryId;
    }
    return bootstrap.libraries[0]?.id ?? null;
  }, [bootstrap, routeLibraryId]);

  const activeLibraryMeta = useMemo(
    () => bootstrap?.libraries.find((lib) => lib.id === activeLibraryId) ?? null,
    [bootstrap, activeLibraryId],
  );

  // Keep URL aligned with resolved libraryId
  useEffect(() => {
    if (!bootstrap) return;
    if (activeLibraryId && routeLibraryId !== activeLibraryId) {
      void navigate({
        to: "/libraries/$libraryId",
        params: { libraryId: activeLibraryId },
        search: routeTab === "deliver" ? { tab: "deliver" } : {},
        replace: true,
      });
    } else if (!activeLibraryId && location.pathname !== "/") {
      void navigate({ to: "/", replace: true });
    }
  }, [bootstrap, activeLibraryId, routeLibraryId, routeTab, location.pathname, navigate]);

  const isLibraryUsable = Boolean(
    activeLibraryId && activeLibraryMeta?.exists && activeLibraryMeta?.hasConfig,
  );

  // 2. Active library snapshot query
  const snapshotQuery = useQuery({
    queryKey: ["library", activeLibraryId, "snapshot"],
    queryFn: () => api.getLibraryArticles(activeLibraryId as string),
    enabled: isLibraryUsable,
  });

  const snapshot = snapshotQuery.data ?? null;

  // Resolve selected article from URL search param or first article in snapshot
  const selectedArticlePath = useMemo(() => {
    if (!snapshot) return routeArticlePath;
    if (routeArticlePath && snapshot.articles.some((a) => a.path === routeArticlePath)) {
      return routeArticlePath;
    }
    return snapshot.articles[0]?.path ?? null;
  }, [snapshot, routeArticlePath]);

  useEffect(() => {
    selectedArticleRef.current = selectedArticlePath;
  }, [selectedArticlePath]);

  // Sync resolved article path into URL search params
  useEffect(() => {
    if (!activeLibraryId || !snapshot) return;
    if (selectedArticlePath && selectedArticlePath !== routeArticlePath) {
      void navigate({
        to: "/libraries/$libraryId",
        params: { libraryId: activeLibraryId },
        search: {
          article: selectedArticlePath,
          ...(routeTab === "deliver" ? { tab: "deliver" } : {}),
        },
        replace: true,
      });
    }
  }, [activeLibraryId, snapshot, selectedArticlePath, routeArticlePath, routeTab, navigate]);

  // 3. Preview query (keepPreviousData + 30s staleTime prevents flicker and makes revisits instant; SSE invalidates on file save)
  const previewQuery = useQuery({
    queryKey: ["library", activeLibraryId, "preview", selectedArticlePath, locale],
    queryFn: () => api.getPreview(activeLibraryId as string, selectedArticlePath as string, locale, false),
    enabled: isLibraryUsable && Boolean(selectedArticlePath),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });

  const handlePrefetchArticle = useCallback(
    (articlePath: string) => {
      if (!activeLibraryId || !isLibraryUsable) return;
      void queryClient.prefetchQuery({
        queryKey: ["library", activeLibraryId, "preview", articlePath, locale],
        queryFn: () => api.getPreview(activeLibraryId, articlePath, locale, false),
        staleTime: 30_000,
      });
    },
    [activeLibraryId, isLibraryUsable, locale, queryClient],
  );

  const preview: PreviewData | null =
    previewQuery.data &&
    previewQuery.data.libraryId === activeLibraryId &&
    previewQuery.data.articlePath === selectedArticlePath
      ? previewQuery.data
      : previewQuery.isPlaceholderData && previewQuery.data?.libraryId === activeLibraryId
        ? previewQuery.data
        : null;
  const activePreview: PreviewData | null =
    preview && preview.libraryId === activeLibraryId && preview.articlePath === selectedArticlePath
      ? preview
      : null;

  const syncSeqRef = useRef(0);

  const syncStatus: "connecting" | "connected" | "disconnected" =
    isLibraryUsable && activeLibraryId && syncState?.libraryId === activeLibraryId
      ? syncState.status
      : "connecting";

  // 4. Subscribe to library SSE file watcher
  useEffect(() => {
    if (!isLibraryUsable || !activeLibraryId) {
      return;
    }

    let sawDisconnect = false;

    const unsubscribe = subscribeLibraryEvents(activeLibraryId, {
      onEvent(event) {
        if (event.type === "connected") {
          setSyncState({ libraryId: activeLibraryId, status: "connected" });
          if (sawDisconnect) {
            sawDisconnect = false;
            void queryClient.invalidateQueries({ queryKey: ["library", activeLibraryId] });
          }
          return;
        }
        if (event.type === "library.removed") {
          void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
          void navigate({ to: "/", replace: true });
          return;
        }
        if (event.type === "config.changed") {
          setLastSyncedTime(new Date().toLocaleTimeString());
          void queryClient.invalidateQueries({ queryKey: ["library", activeLibraryId] });
          return;
        }
        if (event.type === "articles.changed") {
          setLastSyncedTime(new Date().toLocaleTimeString());
          void queryClient.invalidateQueries({
            queryKey: ["library", activeLibraryId, "snapshot"],
          });
          return;
        }
        if (event.type === "article.updated") {
          setLastSyncedTime(new Date().toLocaleTimeString());
          const currentPath = selectedArticleRef.current;
          if (currentPath && (event.invalidateAll || event.paths.includes(currentPath))) {
            const currentLocale = localeRef.current;
            const requestSeq = ++syncSeqRef.current;
            void api
              .getPreview(activeLibraryId, currentPath, currentLocale, true)
              .then((freshData) => {
                if (syncSeqRef.current !== requestSeq) return;
                queryClient.setQueryData(
                  ["library", activeLibraryId, "preview", currentPath, currentLocale],
                  freshData,
                );
              })
              .catch(() => {
                if (syncSeqRef.current !== requestSeq) return;
                void queryClient.invalidateQueries({
                  queryKey: ["library", activeLibraryId, "preview", currentPath, currentLocale],
                });
              });
          }
        }
      },
      onError() {
        sawDisconnect = true;
        setSyncState({ libraryId: activeLibraryId, status: "disconnected" });
      },
    });

    return () => {
      unsubscribe();
    };
  }, [activeLibraryId, isLibraryUsable, navigate, queryClient]);

  function handleSelectLibrary(libraryId: string) {
    if (libraryId === activeLibraryId) return;
    void navigate({
      to: "/libraries/$libraryId",
      params: { libraryId },
      search: {},
    });
  }

  function handleSelectArticle(articlePath: string) {
    if (!activeLibraryId) return;
    void navigate({
      to: "/libraries/$libraryId",
      params: { libraryId: activeLibraryId },
      search: {
        article: articlePath,
        ...(routeTab === "deliver" ? { tab: "deliver" } : {}),
      },
    });
  }

  function handleTabChange(nextTab: InspectorTab) {
    if (!activeLibraryId) return;
    void navigate({
      to: "/libraries/$libraryId",
      params: { libraryId: activeLibraryId },
      search: {
        ...(selectedArticlePath ? { article: selectedArticlePath } : {}),
        ...(nextTab === "deliver" ? { tab: "deliver" } : {}),
      },
      replace: true,
    });
  }

  async function handleManualRefresh() {
    if (!activeLibraryId) {
      await queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      return;
    }
    try {
      const freshSnapshot = await api.refreshLibrary(activeLibraryId);
      queryClient.setQueryData(["library", activeLibraryId, "snapshot"], freshSnapshot);
      const current = selectedArticleRef.current;
      const target =
        current && freshSnapshot.articles.some((a) => a.path === current)
          ? current
          : (freshSnapshot.articles[0]?.path ?? null);
      if (target) {
        const freshPreview = await api.getPreview(activeLibraryId, target, locale, true);
        queryClient.setQueryData(["library", activeLibraryId, "preview", target, locale], freshPreview);
      }
      setLastSyncedTime(new Date().toLocaleTimeString());
    } catch (err) {
      showToast("danger", err instanceof Error ? err.message : String(err));
    }
  }

  async function handleCopyWechat() {
    if (!activePreview) return;
    try {
      await copyWechatRichHtml(activePreview.wechatHtml);
      setCopiedFlash(true);
      setTimeout(() => setCopiedFlash(false), 1800);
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
  }

  function handleInspectorToggle() {
    if (typeof window !== "undefined" && window.innerWidth >= 1280) {
      setDesktopInspectorOpen((prev) => !prev);
    } else {
      setDrawerInspectorOpen((prev) => !prev);
    }
  }

  const handleSnapshotUpdated = useCallback(
    (nextSnap: LibrarySnapshot) => {
      queryClient.setQueryData(["library", nextSnap.library.id, "snapshot"], nextSnap);
      if (selectedArticleRef.current) {
        const currentLocale = localeRef.current;
        void api
          .getPreview(nextSnap.library.id, selectedArticleRef.current, currentLocale, true)
          .then((fresh) => {
            queryClient.setQueryData(
              ["library", nextSnap.library.id, "preview", fresh.articlePath, currentLocale],
              fresh,
            );
          })
          .catch(() => {});
      }
    },
    [queryClient],
  );

  // Boot loading & error states
  if (bootstrapQuery.isPending) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-background text-foreground">
        <Loader2 className="size-5 animate-spin text-brand" aria-hidden="true" />
        <span className="text-xs text-muted-foreground">{t("common.loading")}</span>
      </div>
    );
  }

  if (bootstrapQuery.isError) {
    const bootError =
      bootstrapQuery.error instanceof Error ? bootstrapQuery.error.message : String(bootstrapQuery.error);
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background p-6 text-foreground">
        <EmptyState
          className="w-full max-w-md"
          icon={<FolderOpen className="size-4" />}
          title={t("sync.disconnected")}
          description={bootError}
          action={
            <Button type="button" variant="default" size="sm" onClick={() => void bootstrapQuery.refetch()}>
              <span>{t("preview.retry")}</span>
            </Button>
          }
        />
      </div>
    );
  }

  const isRefreshing = snapshotQuery.isFetching || previewQuery.isFetching;
  const previewErrorMessage = previewQuery.error
    ? previewQuery.error instanceof Error
      ? previewQuery.error.message
      : String(previewQuery.error)
    : snapshotQuery.error
      ? snapshotQuery.error instanceof Error
        ? snapshotQuery.error.message
        : String(snapshotQuery.error)
      : null;

  const sidebarNode = (
    <ArticleSidebar
      t={t}
      activeLibrary={activeLibraryMeta}
      snapshot={snapshot}
      selectedArticlePath={selectedArticlePath}
      syncStatus={syncStatus}
      accountCount={bootstrap?.accounts.items.length ?? 0}
      localeLabel={localeLabel}
      onSelectArticle={handleSelectArticle}
      onPrefetchArticle={handlePrefetchArticle}
      onOpenLibraries={() => setModal("libraries")}
      onOpenAccounts={() => setModal("accounts")}
      onOpenOperations={() => setModal("operations")}
      onToggleLocale={toggleLocale}
      onCloseMobile={() => setMobileNavOpen(false)}
    />
  );

  const inspectorNode =
    snapshot && bootstrap ? (
      <InspectorDrawer
        t={t}
        locale={locale}
        snapshot={snapshot}
        preview={activePreview}
        presets={bootstrap.presets}
        accounts={bootstrap.accounts}
        appearance={appearance}
        activeTab={routeTab}
        onTabChange={handleTabChange}
        onPreviewUpdated={(nextPreview) => {
          queryClient.setQueryData(
            ["library", snapshot.library.id, "preview", nextPreview.articlePath, locale],
            nextPreview,
          );
        }}
        onSnapshotUpdated={handleSnapshotUpdated}
        onOpenAccounts={() => setModal("accounts")}
        onToast={showToast}
      />
    ) : null;

  return (
    <div className="flex min-h-dvh bg-background text-foreground lg:h-dvh lg:overflow-hidden">
      {/* Desktop Left Navigation Rail (resizable) */}
      <aside
        style={{ width: `${sidebarWidth}px` }}
        className="relative hidden h-full shrink-0 border-r border-border lg:block"
      >
        {sidebarNode}
        <button
          type="button"
          aria-label={t("nav.resizeSidebar")}
          title={t("nav.resizeSidebarHint")}
          onPointerDown={handleSidebarResizeStart}
          onPointerMove={handleSidebarResizeMove}
          onPointerUp={handleSidebarResizeEnd}
          onPointerCancel={handleSidebarResizeEnd}
          onDoubleClick={handleSidebarResizeReset}
          onKeyDown={handleSidebarResizeKeyDown}
          className="group absolute inset-y-0 -right-[4px] z-30 w-[9px] cursor-col-resize bg-transparent p-0 focus-visible:outline-none"
        >
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 transition-colors duration-150",
              resizingSidebar
                ? "bg-brand"
                : "bg-transparent group-hover:bg-brand/70 group-focus-visible:bg-brand",
            )}
          />
        </button>
      </aside>

      {/* Mobile Navigation Drawer (<1024px) */}
      {mobileNavOpen ? (
        <dialog
          open
          aria-modal="true"
          aria-label={t("nav.sidebar")}
          className="fixed inset-0 z-40 m-0 flex h-dvh w-screen max-w-none border-0 bg-transparent p-0 text-foreground lg:hidden"
        >
          <button
            type="button"
            aria-label={t("nav.closeMenu")}
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 cursor-default bg-black/40"
          />
          <aside className="relative z-10 h-full w-[276px] max-w-[84vw] border-r border-border shadow-xl">
            {sidebarNode}
          </aside>
        </dialog>
      ) : null}

      {/* Center + Right Workspace */}
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-col lg:h-full lg:overflow-hidden",
          resizingSidebar && "pointer-events-none",
        )}
      >
        {/* Top 48px Header */}
        <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border bg-background/95 px-3 sm:px-4 lg:static">
          {/* Left: mobile menu, quiet breadcrumb, sync status, refresh */}
          <div className="flex min-w-0 items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={() => setMobileNavOpen(true)}
              aria-label={t("nav.openMenu")}
              className="lg:hidden"
            >
              <Menu className="size-4" />
            </Button>

            <nav
              aria-label="Breadcrumb"
              className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
            >
              {!activeLibraryMeta ? (
                <span className="truncate font-medium text-foreground">{t("nav.libraries")}</span>
              ) : (
                <>
                  <span
                    title={activeLibraryMeta.root}
                    className={cn(
                      "max-w-[160px] truncate",
                      selectedArticlePath
                        ? "font-medium text-foreground sm:font-normal sm:text-muted-foreground"
                        : "font-medium text-foreground",
                    )}
                  >
                    {activeLibraryMeta.name}
                  </span>
                  {selectedArticlePath ? (
                    <>
                      <span className="hidden text-border-strong sm:inline">/</span>
                      <span
                        title={selectedArticlePath}
                        className="hidden max-w-[360px] truncate font-mono text-[11px] font-medium text-foreground sm:inline lg:max-w-[440px]"
                      >
                        {selectedArticlePath}
                      </span>
                    </>
                  ) : null}
                </>
              )}
            </nav>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => void handleManualRefresh()}
              aria-label={t("nav.refresh")}
              title={t("nav.refresh")}
            >
              <RefreshCw className={cn("size-3.5", isRefreshing && "animate-spin")} />
            </Button>
          </div>

          {/* Right: viewport switch, day/night canvas, copy CTA, inspector toggle */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {/* Viewport width segmented control */}
            <fieldset
              aria-label={t("preview.viewportLabel")}
              className="hidden items-center rounded-lg border border-border bg-surface-subtle p-0.5 sm:inline-flex"
            >
              <legend className="sr-only">{t("preview.viewportLabel")}</legend>
              <button
                type="button"
                aria-pressed={device === "desktop"}
                onClick={() => setDevice("desktop")}
                title={`${t("preview.desktop")} ${t("preview.desktopWidth")}`}
                className={cn(
                  "inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring",
                  device === "desktop"
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-border"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Monitor className="size-3.5" aria-hidden="true" />
                <span className="hidden md:inline">{t("preview.desktop")}</span>
              </button>
              <button
                type="button"
                aria-pressed={device === "mobile"}
                onClick={() => setDevice("mobile")}
                title={`${t("preview.mobile")} ${t("preview.mobileWidth")}`}
                className={cn(
                  "inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring",
                  device === "mobile"
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-border"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Smartphone className="size-3.5" aria-hidden="true" />
                <span className="hidden md:inline">{t("preview.mobile")}</span>
              </button>
            </fieldset>

            {/* Preview outer canvas Day / Night diagnostic switch */}
            <fieldset
              aria-label={t("preview.appearanceLabel")}
              className="inline-flex items-center rounded-lg border border-border bg-surface-subtle p-0.5"
            >
              <legend className="sr-only">{t("preview.appearanceLabel")}</legend>
              <button
                type="button"
                aria-pressed={appearance === "day"}
                onClick={() => setAppearance("day")}
                title={t("preview.day")}
                className={cn(
                  "inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring",
                  appearance === "day"
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-border"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Sun className="size-3.5" aria-hidden="true" />
                <span className="hidden md:inline">{t("preview.day")}</span>
              </button>
              <button
                type="button"
                aria-pressed={appearance === "night"}
                onClick={() => setAppearance("night")}
                title={t("preview.night")}
                className={cn(
                  "inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring",
                  appearance === "night"
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-border"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Moon className="size-3.5" aria-hidden="true" />
                <span className="hidden md:inline">{t("preview.night")}</span>
              </button>
            </fieldset>

            {activePreview ? (
              <Button type="button" variant="default" size="sm" onClick={() => void handleCopyWechat()}>
                {copiedFlash ? (
                  <>
                    <Check className="size-3.5" />
                    <span>{t("preview.copiedShort")}</span>
                  </>
                ) : (
                  <>
                    <Copy className="size-3.5" />
                    <span>{t("preview.copyWechat")}</span>
                  </>
                )}
              </Button>
            ) : null}

            {snapshot ? (
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label={t("nav.inspector")}
                title={t("nav.inspector")}
                aria-pressed={desktopInspectorOpen || drawerInspectorOpen}
                onClick={handleInspectorToggle}
              >
                <PanelRight className="size-3.5" />
              </Button>
            ) : null}
          </div>
        </header>

        {/* Main Workspace Panes */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {!bootstrap || bootstrap.libraries.length === 0 ? (
            <main className="flex flex-1 items-center justify-center p-6">
              <EmptyState
                className="w-full max-w-md"
                icon={<FolderPlus className="size-4" />}
                title={t("library.emptyTitle")}
                description={t("library.emptyDescription")}
                action={
                  <Button type="button" variant="default" size="sm" onClick={() => setModal("libraries")}>
                    <FolderPlus className="size-3.5" />
                    <span>{t("nav.addLibrary")}</span>
                  </Button>
                }
              />
            </main>
          ) : activeLibraryMeta && (!activeLibraryMeta.exists || !activeLibraryMeta.hasConfig) ? (
            <main className="flex flex-1 items-center justify-center p-6">
              <EmptyState
                className="w-full max-w-md"
                icon={<FolderOpen className="size-4" />}
                title={t("library.missingTitle")}
                description={t("library.missingDescription", { root: activeLibraryMeta.root })}
                action={
                  <Button type="button" variant="default" size="sm" onClick={() => setModal("libraries")}>
                    <span>{t("nav.manageLibraries")}</span>
                  </Button>
                }
              />
            </main>
          ) : snapshot ? (
            <>
              <main className="flex min-h-0 min-w-0 flex-1 flex-col">
                <PreviewStage
                  t={t}
                  preview={preview}
                  targetArticlePath={selectedArticlePath}
                  loading={previewQuery.isFetching}
                  device={device}
                  appearance={appearance}
                  syncStatus={syncStatus}
                  lastSyncedTime={lastSyncedTime}
                  error={previewErrorMessage}
                  onRetry={() => void handleManualRefresh()}
                />
              </main>

              {/* Inline Right Inspector on xl+ */}
              {desktopInspectorOpen ? (
                <aside
                  aria-label={t("nav.inspector")}
                  className="hidden h-full w-[320px] shrink-0 border-l border-border xl:block"
                >
                  {inspectorNode}
                </aside>
              ) : null}

              {/* Slide-over Inspector Drawer on <xl */}
              {drawerInspectorOpen ? (
                <dialog
                  open
                  aria-modal="true"
                  aria-label={t("nav.inspector")}
                  className="fixed inset-0 z-40 m-0 flex h-dvh w-screen max-w-none justify-end border-0 bg-transparent p-0 text-foreground xl:hidden"
                >
                  <button
                    type="button"
                    aria-label={t("common.close")}
                    onClick={() => setDrawerInspectorOpen(false)}
                    className="fixed inset-0 cursor-default bg-black/40"
                  />
                  <aside className="relative z-10 h-full w-[340px] max-w-[90vw] border-l border-border shadow-xl">
                    <InspectorDrawer
                      t={t}
                      locale={locale}
                      snapshot={snapshot}
                      preview={activePreview}
                      presets={bootstrap.presets}
                      accounts={bootstrap.accounts}
                      appearance={appearance}
                      activeTab={routeTab}
                      onTabChange={handleTabChange}
                      onPreviewUpdated={(nextPreview) => {
                        queryClient.setQueryData(
                          ["library", snapshot.library.id, "preview", nextPreview.articlePath, locale],
                          nextPreview,
                        );
                      }}
                      onSnapshotUpdated={handleSnapshotUpdated}
                      onOpenAccounts={() => {
                        setDrawerInspectorOpen(false);
                        setModal("accounts");
                      }}
                      onToast={showToast}
                      onCloseMobile={() => setDrawerInspectorOpen(false)}
                    />
                  </aside>
                </dialog>
              ) : null}
            </>
          ) : snapshotQuery.isError ? (
            <main className="flex flex-1 items-center justify-center p-6">
              <EmptyState
                className="w-full max-w-md"
                icon={<FolderOpen className="size-4" />}
                title={t("library.missingTitle")}
                description={
                  snapshotQuery.error instanceof Error
                    ? snapshotQuery.error.message
                    : String(snapshotQuery.error)
                }
                action={
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={() => void snapshotQuery.refetch()}
                  >
                    <span>{t("preview.retry")}</span>
                  </Button>
                }
              />
            </main>
          ) : (
            <main className="flex flex-1 flex-col items-center justify-center gap-3 p-6">
              <Loader2 className="size-5 animate-spin text-brand" aria-hidden="true" />
              <span className="text-xs text-muted-foreground">{t("common.loading")}</span>
            </main>
          )}
        </div>
      </div>

      {/* Transient toast notification */}
      {toast ? (
        <output
          className={cn(
            "fixed right-4 bottom-4 z-50 max-w-sm rounded-[10px] border px-3.5 py-2.5 text-xs font-medium shadow-[0_12px_28px_-10px_rgba(0,0,0,0.28)] animate-panel-reveal",
            toast.tone === "success"
              ? "border-status-ok-border bg-status-ok-bg text-status-ok-fg"
              : toast.tone === "danger"
                ? "border-status-err-border bg-status-err-bg text-status-err-fg"
                : "border-border bg-card text-foreground",
          )}
        >
          {toast.text}
        </output>
      ) : null}

      {/* Dialogs */}
      {bootstrap ? (
        <>
          <LibraryModal
            open={modal === "libraries"}
            t={t}
            libraries={bootstrap.libraries}
            activeLibraryId={activeLibraryId}
            onClose={() => setModal(null)}
            onSelectLibrary={handleSelectLibrary}
            onLibrariesChanged={async (nextActiveId) => {
              await queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
              if (nextActiveId) {
                void navigate({
                  to: "/libraries/$libraryId",
                  params: { libraryId: nextActiveId },
                  search: {},
                });
              } else {
                void navigate({ to: "/", replace: true });
              }
            }}
          />

          <AccountsModal
            open={modal === "accounts"}
            t={t}
            accounts={bootstrap.accounts}
            onClose={() => setModal(null)}
            onAccountsUpdated={(nextAccounts) => {
              queryClient.setQueryData<BootstrapData>(["bootstrap", locale], (prev) =>
                prev ? { ...prev, accounts: nextAccounts } : prev,
              );
            }}
          />
        </>
      ) : null}

      {snapshot ? (
        <OperationsModal
          open={modal === "operations"}
          t={t}
          libraryId={snapshot.library.id}
          libraryName={snapshot.library.name}
          onClose={() => setModal(null)}
        />
      ) : null}
    </div>
  );
}
