import { createHash } from "node:crypto";
import type { ArticleMetadata, AssetReference, Diagnostic, RenderArtifact } from "@fafa/domain";
import type { ParsedArticle } from "@fafa/markdown";
import type { Nodes, Parent, Root } from "mdast";
import {
  type PreparedCodeBlock,
  type PreparedCodeToken,
  prepareWechatRichContent,
  type WechatRenderPreparation,
} from "./rich-content.js";
import { inlineWechatTheme, type WechatTheme } from "./theme.js";

const RENDERER_VERSION = "wechat-v3";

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
  includeSourceLocations: boolean;
  sourceLineOffset: number;
  preparation: WechatRenderPreparation;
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

function renderCodeBlock(block: PreparedCodeBlock, location: string): string {
  const language = block.language ? `<p class="fafa-code-language">${leaf(block.language)}</p>` : "";
  const lines = block.lines.map((line) => {
    const content = line.map(
      (token) => `<span leaf=""${tokenStyle(token)}>${escapeHtml(token.content)}</span>`,
    );
    return `<p class="fafa-code-line">${content.join("") || leaf(" ")}</p>`;
  });
  const style = `background-color: ${block.background}; color: ${block.foreground}`;
  return `<section class="fafa-code-block"${location} style="${escapeHtml(style)}">${language}${lines.join("")}</section>`;
}

function renderNode(node: Nodes, context: RenderContext): string {
  const location = sourceLocation(node, context);
  switch (node.type) {
    case "root":
      return children(node, context);
    case "text":
      return leaf(node.value);
    case "paragraph":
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
    case "code": {
      const prepared = context.preparation.blocks.get(node);
      if (prepared?.kind === "mermaid") {
        const url = context.assetUrls.get(prepared.asset.id) ?? `asset://${prepared.asset.id}`;
        return `<img class="fafa-image fafa-diagram"${location} src="${escapeHtml(url)}" alt="${escapeHtml(prepared.alt)}">`;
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
      return `<${tag} class="fafa-list"${location}>${children(node, context)}</${tag}>`;
    }
    case "listItem":
      return `<li class="fafa-list-item"${location}>${children(node, context)}</li>`;
    case "link": {
      const url = safeLink(node.url);
      return url
        ? `<a class="fafa-link" href="${escapeHtml(url)}">${children(node, context)}</a>`
        : children(node, context);
    }
    case "image": {
      const image = node;
      const id = image.url.startsWith("asset://") ? image.url.slice("asset://".length) : image.url;
      const url = context.assetUrls.get(id) ?? `asset://${id}`;
      return `<img class="fafa-image"${location} src="${escapeHtml(url)}" alt="${escapeHtml(image.alt ?? "")}">`;
    }
    case "thematicBreak":
      return `<hr class="fafa-divider"${location}>`;
    case "break":
      return "<br>";
    case "table":
      return `<table class="fafa-table"${location}><tbody>${children(node, context)}</tbody></table>`;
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
  const forbidden: Array<[RegExp, string, string]> = [
    [/<style[\s>]/i, "WECHAT_STYLE_TAG", "<style> is not allowed; use inline styles."],
    [/<script[\s>]/i, "WECHAT_SCRIPT_TAG", "<script> is not allowed."],
    [/<\/?div[\s>]/i, "WECHAT_DIV_TAG", "<div> is not allowed; use semantic elements."],
    [/\sclass\s*=/i, "WECHAT_CLASS_ATTRIBUTE", "class attributes are not allowed."],
    [/\sid\s*=/i, "WECHAT_ID_ATTRIBUTE", "id attributes are not allowed."],
    [/position\s*:\s*(fixed|absolute|sticky)/i, "WECHAT_POSITION", "Unsupported position style."],
    [/display\s*:\s*grid/i, "WECHAT_GRID", "CSS grid is not supported."],
    [/var\s*\(\s*--/i, "WECHAT_CSS_VARIABLE", "CSS variables are not supported."],
  ];
  for (const [pattern, code, message] of forbidden) {
    if (pattern.test(html)) diagnostics.push({ code, severity: "error", message });
  }
  if (!/<span\s+leaf="">/i.test(html)) {
    diagnostics.push({
      code: "WECHAT_LEAF_MISSING",
      severity: "error",
      message: 'Rendered text must be wrapped in <span leaf="">.',
    });
  }
  if (final && /(?:asset|file):\/\//i.test(html)) {
    diagnostics.push({
      code: "WECHAT_UNRESOLVED_ASSET",
      severity: "error",
      message: "Final HTML contains an unresolved local asset.",
    });
  }
  if (final && /src="data:/i.test(html)) {
    diagnostics.push({
      code: "WECHAT_DATA_URL",
      severity: "error",
      message: "Final HTML contains a preview-only data URL.",
    });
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
  } = options;
  const preparation =
    options.preparation ?? (await prepareWechatRichContent(article, metadata.codeTheme ?? "github-light"));
  const assets = options.assets ?? [...article.assets, ...preparation.assets];
  const body = renderNode(article.tree as Root, {
    assetUrls,
    includeSourceLocations,
    sourceLineOffset: article.sourceLineOffset,
    preparation,
  });
  const html = inlineWechatTheme(`<section class="fafa-article">${body}</section>`, theme);
  const diagnostics = [
    ...article.diagnostics,
    ...preparation.diagnostics,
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
    buildHash: stableHash(article, metadata, assets, theme, preparation, assetHashes),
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

export { RENDERER_VERSION };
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
