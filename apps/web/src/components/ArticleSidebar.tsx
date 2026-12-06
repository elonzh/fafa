import {
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  FileText,
  Folder,
  FolderOpen,
  History,
  Languages,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { BrandLockup } from "@/components/brand-lockup";
import { ThemeSegmentedToggle } from "@/components/theme-toggle";
import { Input } from "@/components/ui/input";
import { StatusDot, type StatusDotTone } from "@/components/ui/status-dot";
import type { WebTranslator } from "@/i18n";
import { cn } from "@/lib/utils";
import { type ArticleTreeNode, buildArticleTree, filterArticles } from "@/tree";
import type { LibrarySnapshot, LibrarySummary } from "@/types";

interface ArticleSidebarProps {
  t: WebTranslator;
  activeLibrary: LibrarySummary | null;
  snapshot: LibrarySnapshot | null;
  selectedArticlePath: string | null;
  syncStatus: "connecting" | "connected" | "disconnected";
  accountCount: number;
  localeLabel: string;
  onSelectArticle: (articlePath: string) => void;
  onOpenLibraries: () => void;
  onOpenAccounts: () => void;
  onOpenOperations: () => void;
  onToggleLocale: () => void;
  onCloseMobile?: () => void;
}

export function ArticleSidebar({
  t,
  activeLibrary,
  snapshot,
  selectedArticlePath,
  syncStatus,
  accountCount,
  localeLabel,
  onSelectArticle,
  onOpenLibraries,
  onOpenAccounts,
  onOpenOperations,
  onToggleLocale,
  onCloseMobile,
}: ArticleSidebarProps) {
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const articles = useMemo(() => snapshot?.articles ?? [], [snapshot?.articles]);
  const filtered = useMemo(() => filterArticles(articles, query), [articles, query]);
  const tree = useMemo(() => buildArticleTree(filtered), [filtered]);
  const isSearching = query.trim().length > 0;

  const syncTone: StatusDotTone = !activeLibrary
    ? "idle"
    : syncStatus === "connected"
      ? "ok"
      : syncStatus === "connecting"
        ? "loading"
        : "err";

  function toggleFolder(key: string) {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function renderNodes(nodes: ArticleTreeNode[], depth = 0) {
    return nodes.map((node) => {
      if (node.kind === "folder") {
        const isCollapsed = !isSearching && Boolean(collapsed[node.key]);
        return (
          <div key={node.key} className="space-y-0.5">
            <button
              type="button"
              aria-expanded={!isCollapsed}
              onClick={() => toggleFolder(node.key)}
              style={{ paddingLeft: `${8 + depth * 12}px` }}
              className="group flex w-full cursor-pointer items-center justify-between gap-2 rounded-md py-1.5 pr-2 text-left text-xs font-medium text-muted-foreground transition-colors duration-150 hover:bg-surface-hover/80 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                {isCollapsed ? (
                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/80" />
                ) : (
                  <ChevronDown className="size-3.5 shrink-0 text-muted-foreground/80" />
                )}
                <Folder className="size-3.5 shrink-0 text-muted-foreground/80 group-hover:text-foreground" />
                <span className="truncate" title={node.label}>
                  {node.label}
                </span>
              </span>
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                {node.count}
              </span>
            </button>
            {!isCollapsed ? <div className="space-y-0.5">{renderNodes(node.children, depth + 1)}</div> : null}
          </div>
        );
      }

      const active = node.article.path === selectedArticlePath;
      return (
        <button
          key={node.key}
          type="button"
          aria-current={active ? "page" : undefined}
          title={node.article.path}
          onClick={() => {
            onSelectArticle(node.article.path);
            onCloseMobile?.();
          }}
          style={{ paddingLeft: `${10 + depth * 12}px` }}
          className={cn(
            "group flex w-full cursor-pointer items-center gap-2 rounded-md py-1.5 pr-2.5 text-left text-[13px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring",
            active
              ? "bg-card font-medium text-foreground ring-1 ring-border"
              : "text-muted-foreground hover:bg-surface-hover/80 hover:text-foreground",
          )}
        >
          <FileText
            className={cn(
              "size-3.5 shrink-0 transition-colors",
              active ? "text-brand" : "text-muted-foreground/80 group-hover:text-foreground",
            )}
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1 truncate">{node.article.name}</span>
        </button>
      );
    });
  }

  return (
    <div className="flex h-full flex-col bg-surface-subtle">
      {/* Brand header */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-border px-3.5">
        <BrandLockup label={t("app.name")} />
        {onCloseMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label={t("nav.closeMenu")}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground lg:hidden"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>

      {/* Active library switcher + search */}
      <div className="shrink-0 space-y-2 border-b border-border p-2.5">
        <button
          type="button"
          onClick={onOpenLibraries}
          aria-label={t("nav.manageLibraries")}
          title={activeLibrary?.root ?? t("nav.manageLibraries")}
          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-2 text-left transition-colors duration-150 hover:border-border-strong hover:bg-surface-hover/60 focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span className="flex min-w-0 items-center gap-2">
            <FolderOpen className="size-4 shrink-0 text-brand" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-medium text-foreground">
                {activeLibrary ? activeLibrary.name : t("nav.selectLibrary")}
              </span>
              {activeLibrary ? (
                <span className="block truncate font-mono text-[11px] text-muted-foreground">
                  {snapshot ? t("article.count", { count: snapshot.articles.length }) : activeLibrary.id}
                </span>
              ) : null}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            <StatusDot tone={syncTone} size="sm" />
            <ChevronsUpDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
          </span>
        </button>

        {snapshot ? (
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={t("article.searchPlaceholder")}
              placeholder={t("article.searchPlaceholder")}
              className="h-8 pr-7 pl-8 text-xs"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label={t("article.clearSearch")}
                className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Article tree */}
      <nav aria-label={t("nav.sidebar")} className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
        {!snapshot ? (
          <div className="px-2.5 py-6 text-center text-xs text-muted-foreground">
            {activeLibrary ? t("common.loading") : t("library.emptyTitle")}
          </div>
        ) : articles.length === 0 ? (
          <div className="space-y-1 px-2.5 py-6 text-center">
            <p className="text-xs font-medium text-foreground">{t("article.emptyTitle")}</p>
            <p className="text-[11px] leading-relaxed text-muted-foreground text-pretty">
              {t("article.emptyDescription")}
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="space-y-2 px-2.5 py-6 text-center">
            <p className="text-xs text-muted-foreground">{t("article.noMatch")}</p>
            <button
              type="button"
              onClick={() => setQuery("")}
              className="cursor-pointer text-xs font-medium text-brand-foreground hover:underline"
            >
              {t("article.clearSearch")}
            </button>
          </div>
        ) : (
          renderNodes(tree)
        )}
      </nav>

      {/* Footer utility deck */}
      <div className="shrink-0 space-y-2 border-t border-border p-2.5">
        <ThemeSegmentedToggle t={t} />
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenAccounts}
            className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-border bg-card px-2 text-xs font-medium text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t("nav.accounts")}</span>
            {accountCount > 0 ? (
              <span className="font-mono text-[11px] tabular-nums text-foreground">{accountCount}</span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={onOpenOperations}
            disabled={!snapshot}
            className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-border bg-card px-2 text-xs font-medium text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-45"
          >
            <History className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t("nav.operations")}</span>
          </button>
          <button
            type="button"
            onClick={onToggleLocale}
            aria-label={t("nav.language")}
            className="inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Languages className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{localeLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
