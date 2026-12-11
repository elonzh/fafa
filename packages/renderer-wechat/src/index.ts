import { createHash } from "node:crypto";
import {
  type ArticleMetadata,
  type AssetReference,
  type Diagnostic,
  FaFaError,
  IMAGE_CAPTION_MODES,
  type ImageCaptionMode,
  type MiniProgramRegistry,
  type RenderArtifact,
} from "@fafa/domain";
import { type SupportedLocale, createTranslator } from "@fafa/i18n";
import type { ParsedArticle } from "@fafa/markdown";
import type { Code, Image, Link, Nodes, Parent, Root } from "mdast";
import {
  type MiniProgramResolution,
  renderMiniProgramCard,
  renderMiniProgramImageLink,
  renderMiniProgramTextLink,
  resolveMiniProgramEmbeds,
} from "./miniprogram.js";
import {
  type PreparedCodeBlock,
  type PreparedCodeToken,
  type PreparedLatexFormula,
  prepareWechatRichContent,
  type WechatRenderPreparation,
} from "./rich-content.js";
import { inlineWechatTheme, type WechatTheme } from "./theme.js";

const RENDERER_VERSION = "wechat-v6";

export interface ImageCaptionModeSummary {
  id: ImageCaptionMode;
  name: string;
  description: string;
}

const imageCaptionMessages = {
  en: {
    "title-first.name": "title first",
    "title-first.description": "Use the image title, falling back to alt text.",
    "alt-first.name": "alt first",
    "alt-first.description": "Use the image alt text, falling back to the title.",
    "title-only.name": "title only",
    "title-only.description": "Show only the Markdown image title.",
    "alt-only.name": "alt only",
    "alt-only.description": "Show only the Markdown image alt text.",
    "filename.name": "Filename",
    "filename.description": "Show the filename from the image URL or local path.",
    "none.name": "Hidden",
    "none.description": "Do not generate image captions.",
  },
  "zh-CN": {
    "title-first.name": "title 优先",
    "title-first.description": "优先使用图片 title，缺失时使用 alt。",
    "alt-first.name": "alt 优先",
    "alt-first.description": "优先使用图片 alt，缺失时使用 title。",
    "title-only.name": "仅 title",
    "title-only.description": "只显示 Markdown 图片 title。",
    "alt-only.name": "仅 alt",
    "alt-only.description": "只显示 Markdown 图片 alt。",
    "filename.name": "文件名",
    "filename.description": "显示图片 URL 或本地路径中的文件名。",
    "none.name": "不显示",
    "none.description": "不生成图片图注。",
  },
} as const;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function leaf(value: string): string {
  return `<span leaf="">${escapeHtml(value)}</span>`;
}

interface RenderContext {
  assetUrls: Map<string, string>;
  assets: Map<string, AssetReference>;
  imageCaption: ImageCaptionMode;
  includeSourceLocations: boolean;
  sourceLineOffset: number;
  final: boolean;
  preparation: WechatRenderPreparation;
  miniPrograms: MiniProgramResolution;
}

function sourceLocation(node: Nodes, context: RenderContext): string {
  if (!context.includeSourceLocations) return "";
  const line = node.position?.start.line;
  return line ? ` data-fafa-line="${line + context.sourceLineOffset}"` : "";
}

function children(node: Nodes, context: RenderContext): string {
  if (!("children" in node)) return "";
  return (node as Parent).children.map((child) => renderNode(child as Nodes, context)).join("");
}

function safeLink(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

function nonEmpty(value: string | null | undefined): string | undefined {
  const normalized = value?.trim();
  return normalized || undefined;
}

function assetFilename(asset: AssetReference | undefined): string | undefined {
  const source = asset?.source.startsWith("mermaid:") ? asset.filename : asset?.source;
  if (!source) return undefined;
  let path = source;
  try {
    if (/^https:\/\//i.test(source)) path = new URL(source).pathname;
  } catch {
    return undefined;
  }
  const clean = path.split(/[?#]/, 1)[0] ?? path;
  const name = clean.split(/[\\/]/).at(-1);
  if (!name) return undefined;
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

function imageCaption(
  mode: ImageCaptionMode,
  title: string | null | undefined,
  alt: string | null | undefined,
  asset: AssetReference | undefined,
): string | undefined {
  const normalizedTitle = nonEmpty(title);
  const normalizedAlt = nonEmpty(alt);
  if (mode === "title-first") return normalizedTitle ?? normalizedAlt;
  if (mode === "alt-first") return normalizedAlt ?? normalizedTitle;
  if (mode === "title-only") return normalizedTitle;
  if (mode === "alt-only") return normalizedAlt;
  if (mode === "filename") return assetFilename(asset);
  return undefined;
}

function renderImage(
  url: string,
  alt: string | null | undefined,
  title: string | null | undefined,
  asset: AssetReference | undefined,
  className: string,
  location: string,
  context: RenderContext,
  allowCaption: boolean,
): string {
  const normalizedTitle = nonEmpty(title);
  const titleAttribute = normalizedTitle ? ` title="${escapeHtml(normalizedTitle)}"` : "";
  const caption = allowCaption ? imageCaption(context.imageCaption, title, alt, asset) : undefined;
  const image = `<img class="${className}"${caption ? "" : location} src="${escapeHtml(url)}" alt="${escapeHtml(alt ?? "")}"${titleAttribute}>`;
  return caption
    ? `<section class="fafa-image-figure"${location}>${image}<p class="fafa-image-caption">${leaf(caption)}</p></section>`
    : image;
}

function renderMarkdownImageTag(
  image: Image,
  context: RenderContext,
  location: string,
): { imageHtml: string; captionHtml?: string } {
  const id = image.url.startsWith("asset://") ? image.url.slice("asset://".length) : image.url;
  const url = context.assetUrls.get(id) ?? `asset://${id}`;
  const asset = context.assets.get(id);
  const normalizedTitle = nonEmpty(image.title);
  const titleAttribute = normalizedTitle ? ` title="${escapeHtml(normalizedTitle)}"` : "";
  const caption = imageCaption(context.imageCaption, image.title, image.alt, asset);
  const imageHtml = `<img class="fafa-image"${caption ? "" : location} src="${escapeHtml(url)}" alt="${escapeHtml(image.alt ?? "")}"${titleAttribute}>`;
  const captionHtml = caption ? `<p class="fafa-image-caption">${leaf(caption)}</p>` : undefined;
  return { imageHtml, ...(captionHtml ? { captionHtml } : {}) };
}

function renderMarkdownImage(
  image: Image,
  context: RenderContext,
  location: string,
  allowCaption: boolean,
): string {
  const id = image.url.startsWith("asset://") ? image.url.slice("asset://".length) : image.url;
  const url = context.assetUrls.get(id) ?? `asset://${id}`;
  return renderImage(
    url,
    image.alt,
    image.title,
    context.assets.get(id),
    "fafa-image",
    location,
    context,
    allowCaption,
  );
}

function tokenStyle(token: PreparedCodeToken): string {
  const declarations: string[] = [];
  if (token.color) declarations.push(`color: ${token.color}`);
  if (token.backgroundColor) declarations.push(`background-color: ${token.backgroundColor}`);
  if (token.fontStyle !== undefined) {
    if (token.fontStyle & 1) declarations.push("font-style: italic");
    if (token.fontStyle & 2) declarations.push("font-weight: 700");
    const decorations = [
      ...(token.fontStyle & 4 ? ["underline"] : []),
      ...(token.fontStyle & 8 ? ["line-through"] : []),
    ];
    if (decorations.length) declarations.push(`text-decoration: ${decorations.join(" ")}`);
  }
  return declarations.length ? ` style="${escapeHtml(declarations.join("; "))}"` : "";
}

function hexLuminance(hexColor: string): number | undefined {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hexColor.trim());
  if (!match?.[1]) return undefined;
  let hex = match[1];
  if (hex.length === 3) {
    hex = `${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
  }
  const channel = (start: number): number => {
    const srgb = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

function codeLanguageLabelColor(background: string): string {
  const luminance = hexLuminance(background);
  // Light Shiki backgrounds get a dark high-contrast label (>6.8:1 on white); dark backgrounds get a crisp light label (>8:1).
  return luminance !== undefined && luminance < 0.35 ? "#c9d1d9" : "#4b5563";
}

function renderCodeBlock(block: PreparedCodeBlock, location: string): string {
  const labelColor = codeLanguageLabelColor(block.background);
  const language = block.language
    ? `<p class="fafa-code-language" style="color: ${labelColor}">${leaf(block.language)}</p>`
    : "";
  const lines = block.lines.map((line) => {
    const content = line.map(
      (token) => `<span leaf=""${tokenStyle(token)}>${escapeHtml(token.content)}</span>`,
    );
    return `<p class="fafa-code-line">${content.join("") || leaf(" ")}</p>`;
  });
  const style = `background-color: ${block.background}; color: ${block.foreground}`;
  return `<section class="fafa-code-block"${location} style="${escapeHtml(style)}">${language}${lines.join("")}</section>`;
}

function formulaNumber(value: number): string {
  return Number(value.toFixed(3)).toString();
}

function renderFormula(formula: PreparedLatexFormula, location: string, context: RenderContext): string {
  const url = context.assetUrls.get(formula.asset.id) ?? `asset://${formula.asset.id}`;
  const size = `width: ${formulaNumber(Math.max(0, formula.width))}px; height: auto; max-width: 100%`;
  const style = formula.display
    ? `${size}; display: inline-block`
    : `${size}; display: inline-block; vertical-align: ${formulaNumber(formula.verticalAlign)}em`;
  const altText = context.final
    ? formula.display
      ? "块级数学公式"
      : "行内数学公式"
    : (formula.asset.alt ?? "LaTeX formula");
  const image = `<img class="fafa-math fafa-math-${formula.display ? "display" : "inline"}"${formula.display ? "" : location} src="${escapeHtml(url)}" alt="${escapeHtml(altText)}" style="${escapeHtml(style)}">`;
  return formula.display ? `<section class="fafa-math-block"${location}>${image}</section>` : image;
}

function renderNode(node: Nodes, context: RenderContext): string {
  const location = sourceLocation(node, context);
  switch (node.type) {
    case "root":
      return children(node, context);
    case "text":
      return leaf(node.value);
    case "paragraph":
      if (node.children.length === 1 && node.children[0]?.type === "image") {
        return renderMarkdownImage(node.children[0], context, location, true);
      }
      if (node.children.length === 1 && node.children[0]?.type === "link") {
        const linkNode = node.children[0] as Link;
        const resolvedLink = context.miniPrograms.links.get(linkNode);
        if (resolvedLink?.kind === "image" && linkNode.children[0]?.type === "image") {
          const { imageHtml, captionHtml } = renderMarkdownImageTag(
            linkNode.children[0] as Image,
            context,
            "",
          );
          return renderMiniProgramImageLink(
            resolvedLink,
            imageHtml,
            captionHtml,
            location,
            true,
            context.final,
          );
        }
      }
      return `<p class="fafa-paragraph"${location}>${children(node, context)}</p>`;
    case "heading": {
      const depth = node.depth;
      return `<h${depth} class="fafa-heading fafa-heading-${depth}"${location}>${children(node, context)}</h${depth}>`;
    }
    case "strong":
      return `<strong class="fafa-strong">${children(node, context)}</strong>`;
    case "emphasis":
      return `<em class="fafa-emphasis">${children(node, context)}</em>`;
    case "delete":
      return `<span class="fafa-delete">${children(node, context)}</span>`;
    case "inlineCode":
      return `<code class="fafa-inline-code">${leaf(node.value)}</code>`;
    case "inlineMath": {
      const prepared = context.preparation.blocks.get(node);
      return prepared?.kind === "math"
        ? renderFormula(prepared, location, context)
        : `<code class="fafa-inline-code"${location}>${leaf(`$${node.value}$`)}</code>`;
    }
    case "math": {
      const prepared = context.preparation.blocks.get(node);
      return prepared?.kind === "math"
        ? renderFormula(prepared, location, context)
        : `<p class="fafa-paragraph"${location}>${leaf(`$$${node.value}$$`)}</p>`;
    }
    case "code": {
      const miniProgramCard = context.miniPrograms.cards.get(node as Code);
      if (miniProgramCard) {
        const imageUrl = miniProgramCard.imageAssetId
          ? (context.assetUrls.get(miniProgramCard.imageAssetId) ?? `asset://${miniProgramCard.imageAssetId}`)
          : "";
        return renderMiniProgramCard(miniProgramCard, imageUrl, location, context.final);
      }
      const codeLang = node.lang?.trim().toLocaleLowerCase();
      if (codeLang === "miniprogram" || codeLang === "wechat-miniprogram") {
        return "";
      }
      const prepared = context.preparation.blocks.get(node);
      if (prepared?.kind === "mermaid") {
        const url = context.assetUrls.get(prepared.asset.id) ?? `asset://${prepared.asset.id}`;
        return renderImage(
          url,
          prepared.alt,
          undefined,
          prepared.asset,
          "fafa-image fafa-diagram",
          location,
          context,
          true,
        );
      }
      if (prepared?.kind === "code") return renderCodeBlock(prepared, location);
      return renderCodeBlock(
        {
          kind: "code",
          ...(node.lang ? { language: node.lang } : {}),
          lines: node.value.split("\n").map((line) => [{ content: line || " " }]),
          foreground: "#24292f",
          background: "#f6f8fa",
        },
        location,
      );
    }
    case "blockquote":
      return `<section class="fafa-quote"${location}>${children(node, context)}</section>`;
    case "list": {
      const ordered = Boolean(node.ordered);
      const tag = ordered ? "ol" : "ul";
      const startAttr =
        ordered && typeof node.start === "number" && node.start !== 1 ? ` start="${node.start}"` : "";
      return `<${tag} class="fafa-list"${startAttr}${location}>${children(node, context)}</${tag}>`;
    }
    case "listItem": {
      const body = children(node, context);
      if (typeof node.checked === "boolean") {
        const marker = leaf(node.checked ? "☑ " : "☐ ");
        const firstParagraph = /^<p\b[^>]*>/.exec(body);
        const withMarker = firstParagraph
          ? `${firstParagraph[0]}${marker}${body.slice(firstParagraph[0].length)}`
          : `${marker}${body}`;
        return `<li class="fafa-list-item fafa-task-item"${location}>${withMarker}</li>`;
      }
      return `<li class="fafa-list-item"${location}>${body}</li>`;
    }
    case "link": {
      const miniProgramLink = context.miniPrograms.links.get(node as Link);
      if (miniProgramLink) {
        if (miniProgramLink.kind === "image" && node.children[0]?.type === "image") {
          const { imageHtml } = renderMarkdownImageTag(node.children[0] as Image, context, "");
          return renderMiniProgramImageLink(
            miniProgramLink,
            imageHtml,
            undefined,
            location,
            false,
            context.final,
          );
        }
        return renderMiniProgramTextLink(miniProgramLink, children(node, context), location, context.final);
      }
      const url = safeLink(node.url);
      return url
        ? `<a class="fafa-link" href="${escapeHtml(url)}">${children(node, context)}</a>`
        : children(node, context);
    }
    case "image":
      return renderMarkdownImage(node, context, location, false);
    case "thematicBreak":
      return `<hr class="fafa-divider"${location}>`;
    case "break":
      return "<br>";
    case "table": {
      const alignments = Array.isArray(node.align) ? node.align : [];
      const rows = node.children
        .map((row) => {
          const rowLocation = sourceLocation(row, context);
          const cells = row.children
            .map((cell, columnIndex) => {
              const align = alignments[columnIndex];
              const alignStyle =
                align === "left" || align === "center" || align === "right"
                  ? ` style="text-align: ${align}"`
                  : "";
              return `<td class="fafa-table-cell"${alignStyle}>${children(cell, context)}</td>`;
            })
            .join("");
          return `<tr${rowLocation}>${cells}</tr>`;
        })
        .join("");
      return `<table class="fafa-table"${location}><tbody>${rows}</tbody></table>`;
    }
    case "tableRow":
      return `<tr${location}>${children(node, context)}</tr>`;
    case "tableCell":
      return `<td class="fafa-table-cell"${location}>${children(node, context)}</td>`;
    case "html":
      return leaf(node.value);
    default:
      return children(node, context);
  }
}

export function validateWechatHtml(html: string, final = false): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const seenCodes = new Set<string>();
  const report = (code: string, message: string): void => {
    if (seenCodes.has(code)) return;
    seenCodes.add(code);
    diagnostics.push({ code, severity: "error", message });
  };

  let hasLeaf = false;
  let hasVisualElement = false;
  const tagPattern = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g;
  const attrPattern = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

  for (const match of html.matchAll(tagPattern)) {
    const isClosing = match[1] === "/";
    const tagName = (match[2] ?? "").toLowerCase();
    const rawAttrs = match[3] ?? "";

    if (tagName === "style") report("WECHAT_STYLE_TAG", "<style> is not allowed; use inline styles.");
    if (tagName === "script") report("WECHAT_SCRIPT_TAG", "<script> is not allowed.");
    if (tagName === "div") report("WECHAT_DIV_TAG", "<div> is not allowed; use semantic elements.");

    if (isClosing) continue;
    if (tagName === "img" || tagName === "mp-common-miniprogram") {
      hasVisualElement = true;
    }

    for (const attrMatch of rawAttrs.matchAll(attrPattern)) {
      const attrName = (attrMatch[1] ?? "").toLowerCase();
      const attrValue = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? "";
      if (tagName === "span" && attrName === "leaf") {
        hasLeaf = true;
      }
      if (attrName === "class") {
        report("WECHAT_CLASS_ATTRIBUTE", "class attributes are not allowed.");
      }
      if (attrName === "id") {
        report("WECHAT_ID_ATTRIBUTE", "id attributes are not allowed.");
      }
      if (attrName === "style") {
        if (/position\s*:\s*(fixed|absolute|sticky)/i.test(attrValue)) {
          report("WECHAT_POSITION", "Unsupported position style.");
        }
        if (/display\s*:\s*grid/i.test(attrValue)) {
          report("WECHAT_GRID", "CSS grid is not supported.");
        }
        if (/var\s*\(\s*--/i.test(attrValue)) {
          report("WECHAT_CSS_VARIABLE", "CSS variables are not supported.");
        }
      }
      if (final && (attrName === "src" || attrName === "href" || attrName === "data-miniprogram-imageurl")) {
        const trimmedUrl = attrValue.trim();
        if (/^(?:asset|file):\/\//i.test(trimmedUrl)) {
          report("WECHAT_UNRESOLVED_ASSET", "Final HTML contains an unresolved local asset.");
        }
        if (/^data:/i.test(trimmedUrl)) {
          report("WECHAT_DATA_URL", "Final HTML contains a preview-only data URL.");
        }
      }
    }
  }

  const strippedText = html.replace(/<[^>]+>/g, "").trim();
  if (!hasLeaf && (strippedText.length > 0 || !hasVisualElement)) {
    report("WECHAT_LEAF_MISSING", 'Rendered text must be wrapped in <span leaf="">.');
  }
  return diagnostics;
}

function stableHash(
  article: ParsedArticle,
  metadata: ArticleMetadata,
  assets: AssetReference[],
  theme: WechatTheme,
  preparation: WechatRenderPreparation,
  assetHashes: Map<string, string>,
  miniProgramHashPayload: unknown[],
): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        renderer: RENDERER_VERSION,
        markdown: article.manuscript.markdown,
        frontmatter: article.manuscript.frontmatter,
        metadata,
        theme: { id: theme.id, css: theme.css },
        codeTheme: preparation.codeTheme.id,
        miniPrograms: miniProgramHashPayload,
        assets: assets.map((asset) => ({
          id: asset.id,
          source: asset.source,
          hash: assetHashes.get(asset.id),
        })),
        assetHashes: [...assetHashes.entries()].sort(([left], [right]) => left.localeCompare(right)),
      }),
    )
    .digest("hex");
}

export interface RenderWechatOptions {
  theme: WechatTheme;
  assetUrls?: Map<string, string>;
  final?: boolean;
  assetHashes?: Map<string, string>;
  includeSourceLocations?: boolean;
  preparation?: WechatRenderPreparation;
  assets?: AssetReference[];
  miniprograms?: MiniProgramRegistry;
}

export function listImageCaptionModes(locale: SupportedLocale = "zh-CN"): ImageCaptionModeSummary[] {
  const t = createTranslator(locale, imageCaptionMessages);
  return IMAGE_CAPTION_MODES.map((id) => ({
    id,
    name: t(`${id}.name`),
    description: t(`${id}.description`),
  }));
}

export function resolveImageCaptionMode(reference: string): ImageCaptionMode {
  const id = reference.trim() as ImageCaptionMode;
  if (!IMAGE_CAPTION_MODES.includes(id)) {
    throw new FaFaError("CONFIG_INVALID", `Unknown image caption mode: ${reference}`);
  }
  return id;
}

export async function renderWechatArticle(
  article: ParsedArticle,
  metadata: ArticleMetadata,
  options: RenderWechatOptions,
): Promise<RenderArtifact> {
  const {
    theme,
    assetUrls = new Map(),
    final = false,
    assetHashes = new Map(),
    includeSourceLocations = false,
    miniprograms = {},
  } = options;
  const preparation =
    options.preparation ?? (await prepareWechatRichContent(article, metadata.codeTheme ?? "github-light"));
  const assets = options.assets ?? [...article.assets, ...preparation.assets];
  const assetMap = new Map(assets.map((asset) => [asset.id, asset]));
  const miniPrograms = await resolveMiniProgramEmbeds(article, miniprograms, assetMap);
  const imageCaptionMode = resolveImageCaptionMode(metadata.imageCaption ?? "none");
  const body = renderNode(article.tree as Root, {
    assetUrls,
    assets: assetMap,
    imageCaption: imageCaptionMode,
    includeSourceLocations,
    sourceLineOffset: article.sourceLineOffset,
    final,
    preparation,
    miniPrograms,
  });
  const html = inlineWechatTheme(`<section class="fafa-article">${body}</section>`, theme);
  const diagnostics = [
    ...article.diagnostics,
    ...preparation.diagnostics,
    ...miniPrograms.diagnostics,
    ...validateWechatHtml(html, final),
  ];
  for (const asset of assets) {
    if (asset.purpose !== "inline") continue;
    if (!assetUrls.has(asset.id)) {
      diagnostics.push({
        code: "ASSET_URL_MISSING",
        severity: final ? "error" : "warning",
        message: `No rendered URL was provided for ${asset.source}.`,
      });
    }
  }
  return {
    articleId: article.manuscript.id,
    platform: "wechat",
    html,
    buildHash: stableHash(
      article,
      metadata,
      assets,
      theme,
      preparation,
      assetHashes,
      miniPrograms.hashPayload,
    ),
    assets,
    diagnostics,
    generatedAt: new Date().toISOString(),
  };
}

export function wrapWechatPreview(title: string, body: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>body{margin:0;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}.shell{max-width:430px;margin:24px auto;padding:24px;background:#fff;box-shadow:0 8px 32px rgba(0,0,0,.08)}@media(max-width:480px){.shell{margin:0;padding:20px;box-shadow:none}}</style>
</head>
<body><main class="shell">${body}</main></body>
</html>`;
}

export {
  listCodeHighlightThemes,
  prepareWechatRichContent,
  resolveCodeHighlightTheme,
  type CodeHighlightTheme,
  type WechatRenderPreparation,
} from "./rich-content.js";
export {
  inlineWechatTheme,
  listWechatThemePresets,
  resolveWechatTheme,
  type WechatTheme,
  type WechatThemePresetSummary,
} from "./theme.js";
