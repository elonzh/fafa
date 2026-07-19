import { createHash } from "node:crypto";
import { access, readdir, readFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { type AssetReference, type Diagnostic, FaFaError, type SourceManuscript } from "@fafa/domain";
import matter from "gray-matter";
import type { Image, Node, Root } from "mdast";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";

export interface ParsedArticle {
  manuscript: SourceManuscript;
  tree: Root;
  assets: AssetReference[];
  diagnostics: Diagnostic[];
  sourceLineOffset: number;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function articleId(projectRoot: string, sourcePath: string, frontmatter: Record<string, unknown>): string {
  if (typeof frontmatter.id === "string" && frontmatter.id.trim()) return frontmatter.id.trim();
  return relative(projectRoot, sourcePath).slice(0, -extname(sourcePath).length).split(sep).join("/");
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

interface EmbedContext {
  projectRoot: string;
  articleDir: string;
  files?: Promise<string[]>;
  protectedCode: Map<string, string>;
  nextProtectedCode: number;
}

interface ObsidianTarget {
  path: string;
  selector?: string;
  alias?: string;
}

const IGNORED_VAULT_DIRECTORIES = new Set([".obsidian", ".fafa", ".git", "node_modules"]);

function protectCode(context: EmbedContext, markdown: string): string {
  const protect = (value: string): string => {
    const token = `FAFA_PROTECTED_CODE_${context.nextProtectedCode}`;
    context.nextProtectedCode += 1;
    context.protectedCode.set(token, value);
    return token;
  };
  return markdown
    .replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, protect)
    .replace(/(`+)([^`\n]*?)\1/g, protect);
}

function restoreCode(context: EmbedContext, markdown: string): string {
  let restored = markdown;
  for (const [token, code] of context.protectedCode) restored = restored.replaceAll(token, code);
  return restored;
}

function parseObsidianTarget(raw: string): ObsidianTarget {
  const [reference = "", alias] = raw.split("|", 2);
  const hashIndex = reference.indexOf("#");
  if (hashIndex < 0) return { path: reference.trim(), ...(alias?.trim() ? { alias: alias.trim() } : {}) };
  return {
    path: reference.slice(0, hashIndex).trim(),
    selector: reference.slice(hashIndex + 1).trim(),
    ...(alias?.trim() ? { alias: alias.trim() } : {}),
  };
}

async function listVaultFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  async function visit(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    await Promise.all(
      entries.map(async (entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory() && !IGNORED_VAULT_DIRECTORIES.has(entry.name)) await visit(path);
        else if (entry.isFile()) files.push(path);
      }),
    );
  }
  await visit(root);
  return files;
}

async function resolveVaultFile(
  context: EmbedContext,
  currentSource: string,
  target: string,
  defaultExtension = "",
): Promise<string> {
  const decoded = decodeURIComponent(target).replaceAll("\\", "/");
  const withExtension = extname(decoded) || !defaultExtension ? decoded : `${decoded}${defaultExtension}`;
  const candidates = [
    resolve(dirname(currentSource), withExtension),
    resolve(context.projectRoot, withExtension.replace(/^\/+/, "")),
  ];
  for (const candidate of candidates) {
    if (isInside(context.projectRoot, candidate) && (await exists(candidate))) return candidate;
  }

  context.files ??= listVaultFiles(context.projectRoot);
  const expectedName = basename(withExtension).toLocaleLowerCase();
  const matches = (await context.files).filter(
    (candidate) => basename(candidate).toLocaleLowerCase() === expectedName,
  );
  if (matches.length === 1) return matches[0] as string;
  if (matches.length > 1) {
    throw new FaFaError("CHECK_FAILED", `Obsidian link is ambiguous: ${target}`, { matches });
  }
  throw new FaFaError("CHECK_FAILED", `Obsidian link target does not exist: ${target}`, {
    source: currentSource,
  });
}

function extractHeading(markdown: string, heading: string): string | undefined {
  const lines = markdown.split(/\r?\n/);
  const expected = heading.trim().toLocaleLowerCase();
  const start = lines.findIndex((line) => {
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    return match?.[2]?.trim().toLocaleLowerCase() === expected;
  });
  if (start < 0) return undefined;
  const level = /^(#{1,6})/.exec(lines[start] as string)?.[1]?.length ?? 6;
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    const nextLevel = /^(#{1,6})\s+/.exec(lines[index] as string)?.[1]?.length;
    if (nextLevel && nextLevel <= level) {
      end = index;
      break;
    }
  }
  return lines
    .slice(start + 1, end)
    .join("\n")
    .trim();
}

function extractBlock(markdown: string, blockId: string): string | undefined {
  const lines = markdown.split(/\r?\n/);
  const marker = `^${blockId}`;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] as string;
    if (line.trim() === marker) {
      let end = index - 1;
      while (end >= 0 && !(lines[end] as string).trim()) end -= 1;
      let start = end;
      while (
        start > 0 &&
        (lines[start - 1] as string).trim() &&
        !/^#{1,6}\s+/.test(lines[start - 1] as string)
      ) {
        start -= 1;
      }
      return lines
        .slice(start, end + 1)
        .join("\n")
        .trim();
    }
    if (line.trimEnd().endsWith(` ${marker}`)) {
      return line.slice(0, line.lastIndexOf(marker)).trimEnd();
    }
  }
  return undefined;
}

function extractSelection(markdown: string, selector: string | undefined): string {
  if (!selector) return markdown.trim();
  const selected = selector.startsWith("^")
    ? extractBlock(markdown, selector.slice(1))
    : extractHeading(markdown, selector);
  if (selected === undefined) {
    throw new FaFaError("CHECK_FAILED", `Obsidian embed target was not found: #${selector}`);
  }
  return selected;
}

function relativeMarkdownPath(from: string, target: string): string {
  const value = relative(from, target).split(sep).join("/");
  return encodeURI(value.startsWith(".") ? value : `./${value}`);
}

function rewriteRelativeImages(markdown: string, sourceDir: string, articleDir: string): string {
  return markdown.replace(/(!\[[^\]]*\]\()([^\s)]+)(\))/g, (match, open, rawPath, close) => {
    if (/^(?:https?:|data:|asset:)/i.test(rawPath)) return match;
    const target = resolve(sourceDir, decodeURIComponent(rawPath.split(/[?#]/, 1)[0] ?? rawPath));
    return `${open}${relativeMarkdownPath(articleDir, target)}${close}`;
  });
}

async function expandObsidianEmbeds(
  context: EmbedContext,
  currentSource: string,
  markdown: string,
  stack: string[],
): Promise<string> {
  let content = protectCode(context, markdown);
  content =
    dirname(currentSource) === context.articleDir
      ? content
      : rewriteRelativeImages(content, dirname(currentSource), context.articleDir);
  const matches = [...content.matchAll(/!\[\[([^\]]+)\]\]/g)];
  for (const match of matches) {
    const raw = match[0];
    const target = parseObsidianTarget(match[1] as string);
    const targetExtension = extname(target.path).toLocaleLowerCase();
    if (targetExtension && targetExtension !== ".md") {
      const assetPath = await resolveVaultFile(context, currentSource, target.path);
      const replacement = `![${target.alias ?? basename(assetPath, extname(assetPath))}](${relativeMarkdownPath(context.articleDir, assetPath)})`;
      content = content.replace(raw, replacement);
      continue;
    }

    const targetSource = target.path
      ? await resolveVaultFile(context, currentSource, target.path, ".md")
      : currentSource;
    const stackKey = `${targetSource}#${target.selector ?? ""}`;
    if (stack.includes(stackKey) || stack.length >= 12) {
      throw new FaFaError("CHECK_FAILED", `Circular or too-deep Obsidian embed: ${raw}`, { stack });
    }
    const targetMarkdown =
      targetSource === currentSource && !target.path
        ? markdown
        : matter(await readFile(targetSource, "utf8")).content;
    const selected = extractSelection(targetMarkdown, target.selector);
    const replacement = await expandObsidianEmbeds(context, targetSource, selected, [...stack, stackKey]);
    content = content.replace(raw, replacement);
  }

  return content
    .replace(/(?<!!)\[\[([^\]]+)\]\]/g, (_match, rawTarget: string) => {
      const target = parseObsidianTarget(rawTarget);
      return (
        target.alias ?? target.selector?.replace(/^\^/, "") ?? basename(target.path, extname(target.path))
      );
    })
    .replace(/^[ \t]*\^[a-zA-Z0-9-]+[ \t]*$/gm, "")
    .replace(/[ \t]+\^[a-zA-Z0-9-]+(?=[ \t]*$)/gm, "");
}

export async function parseArticle(projectRoot: string, source: string): Promise<ParsedArticle> {
  if (extname(source).toLocaleLowerCase() !== ".md") {
    throw new FaFaError("ARTICLE_NOT_FOUND", `Expected a Markdown note path: ${source}`);
  }
  const articleDir = dirname(source);
  const raw = await readFile(source, "utf8");
  return parseArticleContent(projectRoot, articleDir, raw, source);
}

export async function parseArticleContent(
  projectRoot: string,
  articleDir: string,
  raw: string,
  sourcePath = join(articleDir, "stdin.md"),
): Promise<ParsedArticle> {
  const parsedMatter = matter(raw);
  const frontmatter = parsedMatter.data as Record<string, unknown>;
  const sourceLineOffset = (
    raw.slice(0, Math.max(0, raw.length - parsedMatter.content.length)).match(/\n/g) ?? []
  ).length;
  const embedContext: EmbedContext = {
    projectRoot,
    articleDir,
    protectedCode: new Map(),
    nextProtectedCode: 0,
  };
  const expanded = restoreCode(
    embedContext,
    await expandObsidianEmbeds(embedContext, sourcePath, parsedMatter.content, [`${sourcePath}#`]),
  );
  const tree = unified().use(remarkParse).use(remarkGfm).use(remarkMath).parse(expanded) as Root;
  const diagnostics: Diagnostic[] = [];
  const assets: AssetReference[] = [];
  let imageIndex = 0;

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
        ...(image.title ? { title: image.title } : {}),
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
      ...(image.title ? { title: image.title } : {}),
    });
    image.url = `asset://${id}`;
  }

  const id = articleId(projectRoot, sourcePath, frontmatter);
  if (!id) throw new FaFaError("CONFIG_INVALID", `Could not derive article id for ${sourcePath}`);

  return {
    manuscript: {
      id,
      projectRoot,
      articleDir,
      sourcePath,
      markdown: expanded,
      frontmatter,
    },
    tree,
    assets,
    diagnostics,
    sourceLineOffset,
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
    throw new FaFaError("ASSET_INVALID", `Only project-local paths and HTTPS covers are allowed: ${source}`);
  }
  const resolvedPath = resolve(articleDir, decodeURIComponent(source.split(/[?#]/, 1)[0] ?? source));
  if (!isInside(projectRoot, resolvedPath)) {
    throw new FaFaError("ASSET_INVALID", `Cover escapes project root: ${source}`);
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
  return typeof article.manuscript.frontmatter.title === "string"
    ? article.manuscript.frontmatter.title
    : basename(article.manuscript.sourcePath, extname(article.manuscript.sourcePath));
}
