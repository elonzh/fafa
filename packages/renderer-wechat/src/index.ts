import { createHash } from "node:crypto";
import type { AssetReference, Diagnostic, PlatformVariant, RenderArtifact } from "@fafa/domain";
import type { ParsedArticle } from "@fafa/markdown";
import type { Nodes, Parent, Root } from "mdast";
import { inlineWechatTheme, type WechatTheme } from "./theme.js";

const RENDERER_VERSION = "wechat-v2";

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

function children(node: Nodes, assetUrls: Map<string, string>): string {
  if (!("children" in node)) return "";
  return (node as Parent).children.map((child) => renderNode(child as Nodes, assetUrls)).join("");
}

function safeLink(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

function renderNode(node: Nodes, assetUrls: Map<string, string>): string {
  switch (node.type) {
    case "root":
      return children(node, assetUrls);
    case "text":
      return leaf(node.value);
    case "paragraph":
      return `<p class="fafa-paragraph">${children(node, assetUrls)}</p>`;
    case "heading": {
      const depth = node.depth;
      return `<h${depth} class="fafa-heading fafa-heading-${depth}">${children(node, assetUrls)}</h${depth}>`;
    }
    case "strong":
      return `<strong class="fafa-strong">${children(node, assetUrls)}</strong>`;
    case "emphasis":
      return `<em class="fafa-emphasis">${children(node, assetUrls)}</em>`;
    case "delete":
      return `<span class="fafa-delete">${children(node, assetUrls)}</span>`;
    case "inlineCode":
      return `<code class="fafa-inline-code">${leaf(node.value)}</code>`;
    case "code": {
      const code = node;
      const language = code.lang ? `<p class="fafa-code-language">${leaf(code.lang)}</p>` : "";
      const lines = code.value
        .split("\n")
        .map((line) => `<p class="fafa-code-line">${leaf(line || " ")}</p>`);
      return `<section class="fafa-code-block">${language}${lines.join("")}</section>`;
    }
    case "blockquote":
      return `<section class="fafa-quote">${children(node, assetUrls)}</section>`;
    case "list": {
      const ordered = Boolean(node.ordered);
      const tag = ordered ? "ol" : "ul";
      return `<${tag} class="fafa-list">${children(node, assetUrls)}</${tag}>`;
    }
    case "listItem":
      return `<li class="fafa-list-item">${children(node, assetUrls)}</li>`;
    case "link": {
      const url = safeLink(node.url);
      return url
        ? `<a class="fafa-link" href="${escapeHtml(url)}">${children(node, assetUrls)}</a>`
        : children(node, assetUrls);
    }
    case "image": {
      const image = node;
      const id = image.url.startsWith("asset://") ? image.url.slice("asset://".length) : image.url;
      const url = assetUrls.get(id) ?? `asset://${id}`;
      return `<img class="fafa-image" src="${escapeHtml(url)}" alt="${escapeHtml(image.alt ?? "")}">`;
    }
    case "thematicBreak":
      return '<hr class="fafa-divider">';
    case "break":
      return "<br>";
    case "table":
      return `<table class="fafa-table"><tbody>${children(node, assetUrls)}</tbody></table>`;
    case "tableRow":
      return `<tr>${children(node, assetUrls)}</tr>`;
    case "tableCell":
      return `<td class="fafa-table-cell">${children(node, assetUrls)}</td>`;
    case "html":
      return leaf(node.value);
    default:
      return children(node, assetUrls);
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
  variant: PlatformVariant,
  assets: AssetReference[],
  theme: WechatTheme,
  assetHashes: Map<string, string>,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        renderer: RENDERER_VERSION,
        markdown: article.manuscript.markdown,
        frontmatter: article.manuscript.frontmatter,
        variant,
        theme: { id: theme.id, css: theme.css },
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
}

export function renderWechatArticle(
  article: ParsedArticle,
  variant: PlatformVariant,
  options: RenderWechatOptions,
): RenderArtifact {
  const { theme, assetUrls = new Map(), final = false, assetHashes = new Map() } = options;
  const body = renderNode(article.tree as Root, assetUrls);
  const html = inlineWechatTheme(`<section class="fafa-article">${body}</section>`, theme);
  const diagnostics = [...article.diagnostics, ...validateWechatHtml(html, final)];
  for (const asset of article.assets) {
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
    accountId: variant.accountId,
    platform: "wechat",
    html,
    buildHash: stableHash(article, variant, article.assets, theme, assetHashes),
    assets: article.assets,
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
  inlineWechatTheme,
  listWechatThemePresets,
  resolveWechatTheme,
  type WechatTheme,
  type WechatThemePresetSummary,
} from "./theme.js";
