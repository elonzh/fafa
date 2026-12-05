import { useMemo, useState } from "react";
import type { WebTranslator } from "../i18n";
import { type ArticleTreeNode, buildArticleTree, filterArticles } from "../tree";
import type { LibrarySnapshot } from "../types";

interface ArticleSidebarProps {
  t: WebTranslator;
  snapshot: LibrarySnapshot;
  selectedArticlePath: string | null;
  onSelectArticle: (articlePath: string) => void;
  onOpenOperations: () => void;
}

export function ArticleSidebar({
  t,
  snapshot,
  selectedArticlePath,
  onSelectArticle,
  onOpenOperations,
}: ArticleSidebarProps) {
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const filtered = useMemo(() => filterArticles(snapshot.articles, query), [snapshot.articles, query]);
  const tree = useMemo(() => buildArticleTree(filtered), [filtered]);
  const isSearching = query.trim().length > 0;

  function toggleFolder(key: string) {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function renderNodes(nodes: ArticleTreeNode[], depth = 0) {
    return nodes.map((node) => {
      if (node.kind === "folder") {
        const isCollapsed = !isSearching && Boolean(collapsed[node.key]);
        return (
          <div key={node.key} className="tree-folder">
            <button
              type="button"
              className="tree-folder-btn"
              style={{ paddingLeft: `${10 + depth * 12}px` }}
              aria-expanded={!isCollapsed}
              onClick={() => toggleFolder(node.key)}
            >
              <span className="tree-chevron">{isCollapsed ? "▸" : "▾"}</span>
              <span className="tree-folder-label" title={node.label}>
                {node.label}
              </span>
              <span className="tree-folder-count">{node.count}</span>
            </button>
            {!isCollapsed ? (
              <div className="tree-children">{renderNodes(node.children, depth + 1)}</div>
            ) : null}
          </div>
        );
      }

      const active = node.article.path === selectedArticlePath;
      return (
        <button
          key={node.key}
          type="button"
          className={`tree-article-btn${active ? " active" : ""}`}
          style={{ paddingLeft: `${14 + depth * 12}px` }}
          title={node.article.path}
          onClick={() => onSelectArticle(node.article.path)}
        >
          <span className="tree-article-title">{node.article.name}</span>
          <span className="tree-article-path">{node.article.path}</span>
        </button>
      );
    });
  }

  return (
    <aside className="sidebar" aria-label={t("nav.sidebar")}>
      <div className="sidebar-header">
        <div className="sidebar-lib-meta">
          <div className="sidebar-lib-title">
            <strong title={snapshot.library.root}>{snapshot.library.name}</strong>
            <span className="pill">{t("article.count", { count: snapshot.articles.length })}</span>
          </div>
          <div className="sidebar-lib-path" title={snapshot.library.root}>
            {snapshot.library.root}
          </div>
        </div>
        <input
          type="search"
          className="input input-sm"
          aria-label={t("article.searchPlaceholder")}
          placeholder={t("article.searchPlaceholder")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="sidebar-list">
        {snapshot.articles.length === 0 ? (
          <div className="sidebar-empty">
            <strong>{t("article.emptyTitle")}</strong>
            <p>{t("article.emptyDescription")}</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="sidebar-empty">
            <p>{t("article.emptyTitle")}</p>
          </div>
        ) : (
          renderNodes(tree)
        )}
      </div>

      <div className="sidebar-footer">
        <button type="button" className="btn btn-ghost btn-xs" onClick={onOpenOperations}>
          {t("nav.operations")}
        </button>
        <span className="pill">{snapshot.project.theme}</span>
      </div>
    </aside>
  );
}
