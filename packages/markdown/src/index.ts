import { createHash } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import { basename, join, relative, resolve, sep } from "node:path";
import { type AssetReference, type Diagnostic, FafaError, type SourceManuscript } from "@fafa/domain";
import matter from "gray-matter";
import type { Image, Node, Root } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

export interface ParsedArticle {
  manuscript: SourceManuscript;
  tree: Root;
  assets: AssetReference[];
  diagnostics: Diagnostic[];
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function articleId(projectRoot: string, articleDir: string, frontmatter: Record<string, unknown>): string {
  if (typeof frontmatter.id === "string" && frontmatter.id.trim()) return frontmatter.id.trim();
  return relative(projectRoot, articleDir).split(sep).join("/");
}

function isInside(root: string, candidate: string): boolean {
  const normalizedRoot = `${resolve(root)}${sep}`;
  const normalizedCandidate = resolve(candidate);
  return normalizedCandidate === resolve(root) || normalizedCandidate.startsWith(normalizedRoot);
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function location(node: Node, file: string): NonNullable<Diagnostic["location"]> {
  const start = node.position?.start;
  return start ? { file, line: start.line, column: start.column } : { file };
}

function walk(node: Node, visitor: (node: Node) => void): void {
  visitor(node);
  if ("children" in node && Array.isArray(node.children)) {
    for (const child of node.children as Node[]) walk(child, visitor);
  }
}

export async function parseArticle(
  projectRoot: string,
  articleDir: string,
  sourceFilename = "index.md",
): Promise<ParsedArticle> {
  const sourcePath = join(articleDir, sourceFilename);
  const raw = await readFile(sourcePath, "utf8");
  return parseArticleContent(projectRoot, articleDir, raw, sourcePath);
}

export async function parseArticleContent(
  projectRoot: string,
  articleDir: string,
  raw: string,
  sourcePath = join(articleDir, "<stdin>"),
): Promise<ParsedArticle> {
  const parsedMatter = matter(raw);
  const frontmatter = parsedMatter.data as Record<string, unknown>;
  const tree = unified().use(remarkParse).use(remarkGfm).parse(parsedMatter.content) as Root;
  const diagnostics: Diagnostic[] = [];
  const assets: AssetReference[] = [];
  let imageIndex = 0;

  if (/!\[\[[^\]]+\]\]/.test(parsedMatter.content)) {
    diagnostics.push({
      code: "SHARED_FRAGMENT_DEFERRED",
      severity: "error",
      message: "Shared fragment syntax is not supported in the MVP.",
      location: { file: sourcePath },
      hint: "Inline the fragment content before building this article.",
    });
  }

  walk(tree, (node) => {
    if (node.type === "html") {
      diagnostics.push({
        code: "RAW_HTML_NOT_ALLOWED",
        severity: "error",
        message: "Raw HTML is not allowed in source manuscripts.",
        location: location(node, sourcePath),
        hint: "Use Markdown constructs so the platform renderer can enforce compatibility.",
      });
    }
  });

  const images: Image[] = [];
  walk(tree, (node) => {
    if (node.type === "image") images.push(node as Image);
  });

  for (const image of images) {
    const source = image.url.trim();
    const id = `asset-${imageIndex}-${sha256(`${sourcePath}:${imageIndex}:${source}`).slice(0, 12)}`;
    imageIndex += 1;
    if (/^https:\/\//i.test(source)) {
      assets.push({
        id,
        source,
        origin: "remote",
        purpose: "inline",
        remoteUrl: source,
        ...(image.alt ? { alt: image.alt } : {}),
      });
      image.url = `asset://${id}`;
      continue;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(source)) {
      diagnostics.push({
        code: "ASSET_SCHEME_NOT_ALLOWED",
        severity: "error",
        message: `Only project-local paths and HTTPS images are allowed: ${source}`,
        location: location(image, sourcePath),
      });
      continue;
    }

    const resolvedPath = resolve(articleDir, decodeURIComponent(source.split(/[?#]/, 1)[0] ?? source));
    if (!isInside(projectRoot, resolvedPath)) {
      diagnostics.push({
        code: "ASSET_OUTSIDE_PROJECT",
        severity: "error",
        message: `Asset escapes project root: ${source}`,
        location: location(image, sourcePath),
      });
      continue;
    }
    if (!(await exists(resolvedPath))) {
      diagnostics.push({
        code: "ASSET_NOT_FOUND",
        severity: "error",
        message: `Asset does not exist: ${source}`,
        location: location(image, sourcePath),
      });
      continue;
    }

    assets.push({
      id,
      source,
      origin: resolvedPath.startsWith(`${resolve(articleDir)}${sep}`) ? "article" : "shared",
      purpose: "inline",
      resolvedPath,
      ...(image.alt ? { alt: image.alt } : {}),
    });
    image.url = `asset://${id}`;
  }

  const id = articleId(projectRoot, articleDir, frontmatter);
  if (!id) throw new FafaError("CONFIG_INVALID", `Could not derive article id for ${articleDir}`);

  return {
    manuscript: {
      id,
      projectRoot,
      articleDir,
      sourcePath,
      markdown: parsedMatter.content,
      frontmatter,
    },
    tree,
    assets,
    diagnostics,
  };
}

export function createCoverReference(
  projectRoot: string,
  articleDir: string,
  source: string,
): AssetReference {
  const id = `cover-${sha256(`${articleDir}:${source}`).slice(0, 12)}`;
  if (/^https:\/\//i.test(source)) {
    return { id, source, origin: "remote", purpose: "cover", remoteUrl: source };
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(source)) {
    throw new FafaError("ASSET_INVALID", `Only project-local paths and HTTPS covers are allowed: ${source}`);
  }
  const resolvedPath = resolve(articleDir, decodeURIComponent(source.split(/[?#]/, 1)[0] ?? source));
  if (!isInside(projectRoot, resolvedPath)) {
    throw new FafaError("ASSET_INVALID", `Cover escapes project root: ${source}`);
  }
  return {
    id,
    source,
    origin: resolvedPath.startsWith(`${resolve(articleDir)}${sep}`) ? "article" : "shared",
    purpose: "cover",
    resolvedPath,
  };
}

export function manuscriptDisplayName(article: ParsedArticle): string {
  return typeof article.manuscript.frontmatter.name === "string"
    ? article.manuscript.frontmatter.name
    : basename(article.manuscript.articleDir);
}
