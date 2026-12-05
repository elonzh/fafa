import type { ArticleSummary } from "./types";

export interface ArticleTreeFolder {
  kind: "folder";
  key: string;
  label: string;
  children: ArticleTreeNode[];
  count: number;
}

export interface ArticleTreeFile {
  kind: "article";
  key: string;
  article: ArticleSummary;
}

export type ArticleTreeNode = ArticleTreeFolder | ArticleTreeFile;

interface MutableFolder {
  key: string;
  label: string;
  folders: Map<string, MutableFolder>;
  articles: ArticleSummary[];
}

function finalizeFolder(folder: MutableFolder): ArticleTreeFolder {
  // Collapse single-child folder chains (e.g. "云靖花园/微信公众号/文章") for cleaner navigation
  let current = folder;
  let label = folder.label;
  let key = folder.key;
  while (current.articles.length === 0 && current.folders.size === 1) {
    const onlyChild = [...current.folders.values()][0]!;
    label = `${label}/${onlyChild.label}`;
    key = onlyChild.key;
    current = onlyChild;
  }

  const childFolders = [...current.folders.values()]
    .sort((a, b) => a.label.localeCompare(b.label))
    .map(finalizeFolder);
  const childArticles: ArticleTreeFile[] = [...current.articles]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((article) => ({
      kind: "article",
      key: article.path,
      article,
    }));

  const count = childArticles.length + childFolders.reduce((total, item) => total + item.count, 0);

  return {
    kind: "folder",
    key,
    label,
    children: [...childFolders, ...childArticles],
    count,
  };
}

export function buildArticleTree(articles: readonly ArticleSummary[]): ArticleTreeNode[] {
  const root: MutableFolder = {
    key: "",
    label: "",
    folders: new Map(),
    articles: [],
  };

  for (const article of articles) {
    const normalized = article.path.replaceAll("\\", "/");
    const segments = normalized.split("/").filter(Boolean);
    const dirSegments = segments.slice(0, -1);

    let cursor = root;
    let prefix = "";
    for (const segment of dirSegments) {
      prefix = prefix ? `${prefix}/${segment}` : segment;
      let next = cursor.folders.get(segment);
      if (!next) {
        next = {
          key: prefix,
          label: segment,
          folders: new Map(),
          articles: [],
        };
        cursor.folders.set(segment, next);
      }
      cursor = next;
    }
    cursor.articles.push(article);
  }

  const topFolders = [...root.folders.values()]
    .sort((a, b) => a.label.localeCompare(b.label))
    .map(finalizeFolder);
  const topArticles: ArticleTreeFile[] = [...root.articles]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((article) => ({
      kind: "article",
      key: article.path,
      article,
    }));

  return [...topFolders, ...topArticles];
}

export function filterArticles(articles: readonly ArticleSummary[], query: string): ArticleSummary[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [...articles];
  return articles.filter(
    (article) =>
      article.name.toLowerCase().includes(normalized) ||
      article.path.toLowerCase().includes(normalized) ||
      article.id.toLowerCase().includes(normalized),
  );
}
