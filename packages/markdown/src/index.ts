import { createHash } from "node:crypto";
import { access, readdir, readFile, realpath } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  type AssetReference,
  type Diagnostic,
  FaFaError,
  MINIPROGRAM_ALIAS_PATTERN,
  type MiniProgramServiceType,
  type SourceManuscript,
  WECHAT_MINIPROGRAM_APPID_PATTERN,
} from "@fafa/domain";
import matter from "gray-matter";
import type { Code, Definition, Image, ImageReference, Link, LinkReference, Node, Parent, Root } from "mdast";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { parse as parseYaml } from "yaml";

export interface ParsedMiniProgramCard {
  ref?: string;
  appId?: string;
  title: string;
  imageAssetId?: string;
  path?: string;
  nickname?: string;
  serviceType?: MiniProgramServiceType;
}

export interface ParsedMiniProgramLink {
  kind: "text" | "image";
  ref?: string;
  appId?: string;
  path?: string;
  nickname?: string;
}

export interface ParsedArticle {
  manuscript: SourceManuscript;
  tree: Root;
  assets: AssetReference[];
  miniProgramCards: ReadonlyMap<Code, ParsedMiniProgramCard>;
  miniProgramLinks: ReadonlyMap<Link, ParsedMiniProgramLink>;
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
  const rel = relative(resolve(root), resolve(candidate));
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`));
}

async function isCanonicallyInside(root: string, candidate: string): Promise<boolean> {
  if (!isInside(root, candidate)) return false;
  try {
    const [canonicalRoot, canonicalCandidate] = await Promise.all([
      realpath(resolve(root)),
      realpath(resolve(candidate)),
    ]);
    return isInside(canonicalRoot, canonicalCandidate);
  } catch {
    return false;
  }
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
    const token = `FAFA_PROTECTED_CODE_${context.nextProtectedCode}_END`;
    context.nextProtectedCode += 1;
    context.protectedCode.set(token, value);
    return token;
  };

  // Line-by-line fence scanner that handles top-level fences as well as fences nested inside blockquotes or lists.
  const lines = markdown.split(/\r?\n/);
  const output: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] as string;
    const openMatch = /^((?:[ \t]*>[ \t]?)*[ \t]*)(`{3,}|~{3,})([^\n]*)$/.exec(line);
    if (openMatch) {
      const prefix = openMatch[1] ?? "";
      const fence = openMatch[2] as string;
      const fenceChar = fence[0] as string;
      const fenceLen = fence.length;
      const info = openMatch[3] ?? "";
      // Backtick info strings cannot contain backticks per CommonMark.
      if (fenceChar === "`" && info.includes("`")) {
        output.push(line.replace(/(`+)([^`\n]*?)\1/g, protect));
        index += 1;
        continue;
      }
      const quotePrefixCount = (prefix.match(/>/g) ?? []).length;
      const closePattern = new RegExp(
        `^(?:[ \\t]*>[ \\t]?){${quotePrefixCount}}[ \\t]*${fenceChar}{${fenceLen},}[ \\t]*$`,
      );
      const blockLines = [line];
      index += 1;
      while (index < lines.length) {
        const nextLine = lines[index] as string;
        blockLines.push(nextLine);
        index += 1;
        if (closePattern.test(nextLine)) break;
      }
      output.push(protect(blockLines.join("\n")));
      continue;
    }
    output.push(line.replace(/(`+)([^`\n]*?)\1/g, protect));
    index += 1;
  }

  return output.join("\n");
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
    if (isInside(context.projectRoot, candidate) && (await exists(candidate))) {
      if (!(await isCanonicallyInside(context.projectRoot, candidate))) {
        throw new FaFaError(
          "CHECK_FAILED",
          `Obsidian link target escapes project root via symlink: ${target}`,
          {
            source: currentSource,
          },
        );
      }
      return candidate;
    }
  }

  context.files ??= listVaultFiles(context.projectRoot);
  const expectedName = basename(withExtension).toLocaleLowerCase();
  const matches = (await context.files).filter(
    (candidate) => basename(candidate).toLocaleLowerCase() === expectedName,
  );
  if (matches.length === 1) {
    const matched = matches[0] as string;
    if (!(await isCanonicallyInside(context.projectRoot, matched))) {
      throw new FaFaError(
        "CHECK_FAILED",
        `Obsidian link target escapes project root via symlink: ${target}`,
        {
          source: currentSource,
        },
      );
    }
    return matched;
  }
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
  return markdown.replace(
    /(!\[[^\]]*\]\()([^\s)]+)((?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\))/g,
    (match, open, rawPath, close) => {
      if (/^(?:https?:|data:|asset:)/i.test(rawPath)) return match;
      const target = resolve(sourceDir, decodeURIComponent(rawPath.split(/[?#]/, 1)[0] ?? rawPath));
      return `${open}${relativeMarkdownPath(articleDir, target)}${close}`;
    },
  );
}

function rewriteRelativeMiniProgramImages(markdown: string, sourceDir: string, articleDir: string): string {
  return markdown.replace(
    /^(`{3,}|~{3,})[ \t]*(?:wechat-)?miniprogram[ \t]*\r?\n([\s\S]*?)^\1[ \t]*$/gim,
    (block) =>
      block.replace(
        /^([ \t]*image[ \t]*:[ \t]*)(['"]?)([^'"\r\n]+)\2([ \t]*)$/gm,
        (line, prefix: string, quote: string, rawPath: string, suffix: string) => {
          const trimmed = rawPath.trim();
          if (!trimmed || /^(?:https?:|data:|asset:)/i.test(trimmed)) return line;
          const target = resolve(sourceDir, decodeURIComponent(trimmed.split(/[?#]/, 1)[0] ?? trimmed));
          return `${prefix}${quote}${relativeMarkdownPath(articleDir, target)}${quote}${suffix}`;
        },
      ),
  );
}

async function expandObsidianEmbeds(
  context: EmbedContext,
  currentSource: string,
  markdown: string,
  stack: string[],
): Promise<string> {
  const prepared =
    dirname(currentSource) === context.articleDir
      ? markdown
      : rewriteRelativeMiniProgramImages(markdown, dirname(currentSource), context.articleDir);
  let content = protectCode(context, prepared);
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

function normalizeReferenceIdentifier(value: string): string {
  return value.trim().toLowerCase().replaceAll(/\s+/g, " ");
}

function resolveReferenceDefinitions(tree: Root, sourcePath: string, diagnostics: Diagnostic[]): void {
  const definitions = new Map<string, Definition>();
  walk(tree, (node) => {
    if (node.type === "definition") {
      const def = node as Definition;
      const key = normalizeReferenceIdentifier(def.identifier);
      if (!definitions.has(key)) definitions.set(key, def);
    }
  });

  function transformParent(parent: Parent): void {
    for (let index = 0; index < parent.children.length; index += 1) {
      const child = parent.children[index] as Node;
      if (child.type === "imageReference") {
        const ref = child as ImageReference;
        const def = definitions.get(normalizeReferenceIdentifier(ref.identifier));
        if (def) {
          const imageNode: Image = {
            type: "image",
            url: def.url,
            ...(ref.alt ? { alt: ref.alt } : {}),
            ...(def.title ? { title: def.title } : {}),
            ...(ref.position ? { position: ref.position } : {}),
          };
          parent.children[index] = imageNode;
        } else {
          diagnostics.push({
            code: "REFERENCE_NOT_FOUND",
            severity: "warning",
            message: `Reference definition not found for image: [${ref.label ?? ref.identifier}]`,
            location: location(ref, sourcePath),
          });
        }
        continue;
      }
      if (child.type === "linkReference") {
        const ref = child as LinkReference;
        const def = definitions.get(normalizeReferenceIdentifier(ref.identifier));
        if (def) {
          const linkNode: Link = {
            type: "link",
            url: def.url,
            ...(def.title ? { title: def.title } : {}),
            children: ref.children,
            ...(ref.position ? { position: ref.position } : {}),
          };
          parent.children[index] = linkNode;
          transformParent(linkNode);
        } else {
          diagnostics.push({
            code: "REFERENCE_NOT_FOUND",
            severity: "warning",
            message: `Reference definition not found for link: [${ref.label ?? ref.identifier}]`,
            location: location(ref, sourcePath),
          });
          transformParent(ref);
        }
        continue;
      }
      if ("children" in child && Array.isArray((child as Parent).children)) {
        transformParent(child as Parent);
      }
    }
  }

  transformParent(tree);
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
  resolveReferenceDefinitions(tree, sourcePath, diagnostics);
  const assets: AssetReference[] = [];
  const miniProgramCards = new Map<Code, ParsedMiniProgramCard>();
  const miniProgramLinks = new Map<Link, ParsedMiniProgramLink>();
  let imageIndex = 0;

  async function registerInlineImageAsset(
    sourceInput: string,
    node: Node,
    meta?: { alt?: string; title?: string },
  ): Promise<string | undefined> {
    const source = sourceInput.trim();
    const id = `asset-${imageIndex}-${sha256(`${sourcePath}:${imageIndex}:${source}`).slice(0, 12)}`;
    imageIndex += 1;
    if (/^https:\/\//i.test(source)) {
      assets.push({
        id,
        source,
        origin: "remote",
        purpose: "inline",
        remoteUrl: source,
        ...(meta?.alt ? { alt: meta.alt } : {}),
        ...(meta?.title ? { title: meta.title } : {}),
      });
      return id;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(source)) {
      diagnostics.push({
        code: "ASSET_SCHEME_NOT_ALLOWED",
        severity: "error",
        message: `Only project-local paths and HTTPS images are allowed: ${source}`,
        location: location(node, sourcePath),
      });
      return undefined;
    }

    const resolvedPath = resolve(articleDir, decodeURIComponent(source.split(/[?#]/, 1)[0] ?? source));
    if (!isInside(projectRoot, resolvedPath)) {
      diagnostics.push({
        code: "ASSET_OUTSIDE_PROJECT",
        severity: "error",
        message: `Asset escapes project root: ${source}`,
        location: location(node, sourcePath),
      });
      return undefined;
    }
    if (!(await exists(resolvedPath))) {
      diagnostics.push({
        code: "ASSET_NOT_FOUND",
        severity: "error",
        message: `Asset does not exist: ${source}`,
        location: location(node, sourcePath),
      });
      return undefined;
    }
    if (!(await isCanonicallyInside(projectRoot, resolvedPath))) {
      diagnostics.push({
        code: "ASSET_OUTSIDE_PROJECT",
        severity: "error",
        message: `Asset escapes project root via symlink: ${source}`,
        location: location(node, sourcePath),
      });
      return undefined;
    }

    assets.push({
      id,
      source,
      origin: resolvedPath.startsWith(`${resolve(articleDir)}${sep}`) ? "article" : "shared",
      purpose: "inline",
      resolvedPath,
      ...(meta?.alt ? { alt: meta.alt } : {}),
      ...(meta?.title ? { title: meta.title } : {}),
    });
    return id;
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
  const miniProgramCodeNodes: Code[] = [];
  const linkNodes: Link[] = [];
  walk(tree, (node) => {
    if (node.type === "image") images.push(node as Image);
    if (node.type === "code") {
      const lang = (node as Code).lang?.trim().toLowerCase();
      if (lang === "miniprogram" || lang === "wechat-miniprogram") {
        miniProgramCodeNodes.push(node as Code);
      }
    }
    if (node.type === "link" && /^miniprogram:/i.test((node as Link).url.trim())) {
      linkNodes.push(node as Link);
    }
  });

  for (const image of images) {
    const id = await registerInlineImageAsset(image.url, image, {
      ...(image.alt ? { alt: image.alt } : {}),
      ...(image.title ? { title: image.title } : {}),
    });
    if (id) image.url = `asset://${id}`;
  }

  const allowedCardKeys = new Set(["ref", "appId", "title", "image", "path", "nickname", "serviceType"]);
  for (const codeNode of miniProgramCodeNodes) {
    const loc = location(codeNode, sourcePath);
    let parsedCard: unknown;
    try {
      parsedCard = parseYaml(codeNode.value);
    } catch (error) {
      diagnostics.push({
        code: "MINIPROGRAM_CARD_INVALID",
        severity: "error",
        message: `Invalid YAML in miniprogram card block: ${error instanceof Error ? error.message : String(error)}`,
        location: loc,
      });
      continue;
    }

    if (!parsedCard || typeof parsedCard !== "object" || Array.isArray(parsedCard)) {
      diagnostics.push({
        code: "MINIPROGRAM_CARD_INVALID",
        severity: "error",
        message: "Mini Program card block must be a YAML mapping.",
        location: loc,
        hint: "Specify fields such as ref or appId, title, image, and optional path.",
      });
      continue;
    }

    const cardFields = parsedCard as Record<string, unknown>;
    const unknownKeys = Object.keys(cardFields).filter((key) => !allowedCardKeys.has(key));
    let invalid = false;
    if (unknownKeys.length > 0) {
      diagnostics.push({
        code: "MINIPROGRAM_CARD_INVALID",
        severity: "error",
        message: `Unknown field(s) in miniprogram card block: ${unknownKeys.join(", ")}`,
        location: loc,
        hint: "Allowed fields: ref, appId, title, image, path, nickname, serviceType.",
      });
      invalid = true;
    }

    const ref =
      typeof cardFields.ref === "string" && cardFields.ref.trim() ? cardFields.ref.trim() : undefined;
    if (cardFields.ref !== undefined && (!ref || !MINIPROGRAM_ALIAS_PATTERN.test(ref))) {
      diagnostics.push({
        code: "MINIPROGRAM_CARD_INVALID",
        severity: "error",
        message: `Invalid miniprogram ref: ${String(cardFields.ref)}`,
        location: loc,
      });
      invalid = true;
    }

    const appId =
      typeof cardFields.appId === "string" && cardFields.appId.trim() ? cardFields.appId.trim() : undefined;
    if (cardFields.appId !== undefined && (!appId || !WECHAT_MINIPROGRAM_APPID_PATTERN.test(appId))) {
      diagnostics.push({
        code: "MINIPROGRAM_CARD_INVALID",
        severity: "error",
        message: `Invalid miniprogram appId: ${String(cardFields.appId)}`,
        location: loc,
        hint: "Use a WeChat Mini Program AppID like wx1234567890abcdef.",
      });
      invalid = true;
    }

    if (!ref && !appId) {
      diagnostics.push({
        code: "MINIPROGRAM_CARD_INVALID",
        severity: "error",
        message: "Mini Program card block requires either ref or appId.",
        location: loc,
      });
      invalid = true;
    }

    const title =
      typeof cardFields.title === "string" && cardFields.title.trim() ? cardFields.title.trim() : undefined;
    if (!title) {
      diagnostics.push({
        code: "MINIPROGRAM_CARD_INVALID",
        severity: "error",
        message: "Mini Program card block requires a non-empty title.",
        location: loc,
      });
      invalid = true;
    }

    const imageSource =
      typeof cardFields.image === "string" && cardFields.image.trim() ? cardFields.image.trim() : undefined;
    if (!imageSource) {
      diagnostics.push({
        code: "MINIPROGRAM_CARD_INVALID",
        severity: "error",
        message: "Mini Program card block requires a non-empty image.",
        location: loc,
      });
      invalid = true;
    }

    let path: string | undefined;
    if (cardFields.path !== undefined) {
      if (typeof cardFields.path !== "string") {
        diagnostics.push({
          code: "MINIPROGRAM_CARD_INVALID",
          severity: "error",
          message: "Mini Program card path must be a string.",
          location: loc,
        });
        invalid = true;
      } else {
        const normalizedPath = cardFields.path.trim().replace(/^\/+/, "");
        if (normalizedPath) path = normalizedPath;
      }
    }

    let nickname: string | undefined;
    if (cardFields.nickname !== undefined) {
      if (typeof cardFields.nickname !== "string" || !cardFields.nickname.trim()) {
        diagnostics.push({
          code: "MINIPROGRAM_CARD_INVALID",
          severity: "error",
          message: "Mini Program card nickname must be a non-empty string.",
          location: loc,
        });
        invalid = true;
      } else {
        nickname = cardFields.nickname.trim();
      }
    }

    let serviceType: MiniProgramServiceType | undefined;
    if (cardFields.serviceType !== undefined) {
      if (cardFields.serviceType !== 0 && cardFields.serviceType !== 1 && cardFields.serviceType !== 2) {
        diagnostics.push({
          code: "MINIPROGRAM_CARD_INVALID",
          severity: "error",
          message: `Mini Program card serviceType must be 0, 1, or 2: ${String(cardFields.serviceType)}`,
          location: loc,
        });
        invalid = true;
      } else {
        serviceType = cardFields.serviceType;
      }
    }

    const imageAssetId = imageSource
      ? await registerInlineImageAsset(imageSource, codeNode, title ? { alt: title } : undefined)
      : undefined;

    if (!invalid && title) {
      miniProgramCards.set(codeNode, {
        ...(ref ? { ref } : {}),
        ...(appId ? { appId } : {}),
        title,
        ...(imageAssetId ? { imageAssetId } : {}),
        ...(path ? { path } : {}),
        ...(nickname ? { nickname } : {}),
        ...(serviceType === undefined ? {} : { serviceType }),
      });
    }
  }

  for (const linkNode of linkNodes) {
    const loc = location(linkNode, sourcePath);
    const rawUrl = linkNode.url.trim();
    let parsedUrl: URL | undefined;
    try {
      const candidate = new URL(rawUrl);
      if (candidate.protocol === "miniprogram:" && candidate.hostname) {
        parsedUrl = candidate;
      }
    } catch {
      parsedUrl = undefined;
    }
    if (!parsedUrl) {
      diagnostics.push({
        code: "MINIPROGRAM_LINK_INVALID",
        severity: "error",
        message: `Invalid Mini Program link URL: ${rawUrl}`,
        location: loc,
        hint: "Use miniprogram://<alias-or-appId>/<page-path>.",
      });
      continue;
    }

    const target = parsedUrl.hostname;
    const normalizedPathname = parsedUrl.pathname.replace(/^\/+/, "");
    const path = `${normalizedPathname}${parsedUrl.search}` || undefined;
    const isDirectAppId = WECHAT_MINIPROGRAM_APPID_PATTERN.test(target);
    if (!isDirectAppId && !MINIPROGRAM_ALIAS_PATTERN.test(target)) {
      diagnostics.push({
        code: "MINIPROGRAM_LINK_INVALID",
        severity: "error",
        message: `Invalid Mini Program target in link: ${target}`,
        location: loc,
        hint: "Use a registered alias from fafa.config.yaml or a valid AppID like wx1234567890abcdef.",
      });
      continue;
    }

    const kind: ParsedMiniProgramLink["kind"] =
      linkNode.children.length === 1 && linkNode.children[0]?.type === "image" ? "image" : "text";
    const nickname = linkNode.title?.trim() || undefined;
    miniProgramLinks.set(linkNode, {
      kind,
      ...(isDirectAppId ? { appId: target } : { ref: target }),
      ...(path ? { path } : {}),
      ...(nickname ? { nickname } : {}),
    });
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
    miniProgramCards,
    miniProgramLinks,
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
