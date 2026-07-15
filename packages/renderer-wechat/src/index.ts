import { createHash } from "node:crypto";
import type { AssetReference, Diagnostic, PlatformVariant, RenderArtifact } from "@fafa/domain";
import type { ParsedArticle } from "@fafa/markdown";
import type { Nodes, Parent, Root } from "mdast";

const RENDERER_VERSION = "wechat-v1";

interface Theme {
  id: string;
  root: string;
  paragraph: string;
  heading: Record<number, string>;
  link: string;
  quote: string;
  code: string;
  inlineCode: string;
  list: string;
  table: string;
  cell: string;
  image: string;
}

const themes: Record<string, Theme> = {
  default: {
    id: "default",
    root: "font-size:16px;line-height:1.75;color:#1f2937;letter-spacing:0.02em;word-break:break-word",
    paragraph: "margin:1em 0;text-align:justify",
    heading: {
      1: "margin:1.8em 0 1em;font-size:1.5em;line-height:1.35;color:#111827;text-align:center;font-weight:700",
      2: "margin:1.8em 0 0.9em;padding:0.15em 0 0.15em 0.65em;border-left:4px solid #2563eb;font-size:1.25em;line-height:1.4;color:#111827;font-weight:700",
      3: "margin:1.5em 0 0.75em;font-size:1.1em;line-height:1.45;color:#1d4ed8;font-weight:700",
      4: "margin:1.3em 0 0.65em;font-size:1em;color:#111827;font-weight:700",
      5: "margin:1.2em 0 0.6em;font-size:1em;color:#374151;font-weight:700",
      6: "margin:1.2em 0 0.6em;font-size:0.95em;color:#4b5563;font-weight:700",
    },
    link: "color:#2563eb;text-decoration:none;border-bottom:1px solid #93c5fd",
    quote: "margin:1.2em 0;padding:0.8em 1em;border-left:3px solid #93c5fd;background:#eff6ff;color:#374151",
    code: "margin:1.2em 0;padding:0.9em 1em;border-radius:8px;background:#111827;color:#e5e7eb;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;line-height:1.65;overflow-x:auto",
    inlineCode:
      "padding:0.12em 0.35em;border-radius:4px;background:#f3f4f6;color:#be123c;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.88em",
    list: "margin:0.8em 0;padding-left:1.5em",
    table: "width:100%;margin:1.2em 0;border-collapse:collapse;table-layout:fixed",
    cell: "padding:0.55em 0.65em;border:1px solid #d1d5db;font-size:0.88em;vertical-align:top;word-break:break-word",
    image: "max-width:100%;height:auto;display:block;margin:1.2em auto",
  },
  minimal: {
    id: "minimal",
    root: "font-size:16px;line-height:1.8;color:#222;letter-spacing:0;word-break:break-word",
    paragraph: "margin:1em 0;text-align:left",
    heading: {
      1: "margin:1.6em 0 1em;font-size:1.45em;text-align:center;color:#111;font-weight:700",
      2: "margin:1.6em 0 0.8em;font-size:1.22em;color:#111;font-weight:700",
      3: "margin:1.4em 0 0.7em;font-size:1.08em;color:#222;font-weight:700",
      4: "margin:1.2em 0 0.6em;font-size:1em;color:#222;font-weight:700",
      5: "margin:1.2em 0 0.6em;font-size:1em;color:#333;font-weight:700",
      6: "margin:1.2em 0 0.6em;font-size:0.95em;color:#444;font-weight:700",
    },
    link: "color:#333;text-decoration:underline",
    quote: "margin:1.2em 0;padding-left:1em;border-left:2px solid #aaa;color:#555",
    code: "margin:1.2em 0;padding:0.9em;border:1px solid #ddd;background:#fafafa;color:#222;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;line-height:1.6;overflow-x:auto",
    inlineCode:
      "padding:0.1em 0.3em;background:#f5f5f5;color:#222;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.88em",
    list: "margin:0.8em 0;padding-left:1.5em",
    table: "width:100%;margin:1.2em 0;border-collapse:collapse;table-layout:fixed",
    cell: "padding:0.5em;border:1px solid #bbb;font-size:0.88em;vertical-align:top;word-break:break-word",
    image: "max-width:100%;height:auto;display:block;margin:1.2em auto",
  },
};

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

function children(node: Nodes, theme: Theme, assetUrls: Map<string, string>): string {
  if (!("children" in node)) return "";
  return (node as Parent).children.map((child) => renderNode(child as Nodes, theme, assetUrls)).join("");
}

function safeLink(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

function renderNode(node: Nodes, theme: Theme, assetUrls: Map<string, string>): string {
  switch (node.type) {
    case "root":
      return children(node, theme, assetUrls);
    case "text":
      return leaf(node.value);
    case "paragraph":
      return `<p style="${theme.paragraph}">${children(node, theme, assetUrls)}</p>`;
    case "heading": {
      const depth = node.depth;
      return `<h${depth} style="${theme.heading[depth] ?? theme.heading[6]}">${children(node, theme, assetUrls)}</h${depth}>`;
    }
    case "strong":
      return `<strong style="font-weight:700;color:inherit">${children(node, theme, assetUrls)}</strong>`;
    case "emphasis":
      return `<em style="font-style:italic">${children(node, theme, assetUrls)}</em>`;
    case "delete":
      return `<span style="text-decoration:line-through">${children(node, theme, assetUrls)}</span>`;
    case "inlineCode":
      return `<code style="${theme.inlineCode}">${leaf(node.value)}</code>`;
    case "code": {
      const code = node;
      const language = code.lang ? `<p style="margin:0 0 0.5em;color:#9ca3af">${leaf(code.lang)}</p>` : "";
      const lines = code.value
        .split("\n")
        .map((line) => `<p style="margin:0;white-space:normal">${leaf(line || " ")}</p>`);
      return `<section style="${theme.code}">${language}${lines.join("")}</section>`;
    }
    case "blockquote":
      return `<section style="${theme.quote}">${children(node, theme, assetUrls)}</section>`;
    case "list": {
      const ordered = Boolean(node.ordered);
      const tag = ordered ? "ol" : "ul";
      return `<${tag} style="${theme.list}">${children(node, theme, assetUrls)}</${tag}>`;
    }
    case "listItem":
      return `<li style="margin:0.35em 0">${children(node, theme, assetUrls)}</li>`;
    case "link": {
      const url = safeLink(node.url);
      return url
        ? `<a href="${escapeHtml(url)}" style="${theme.link}">${children(node, theme, assetUrls)}</a>`
        : children(node, theme, assetUrls);
    }
    case "image": {
      const image = node;
      const id = image.url.startsWith("asset://") ? image.url.slice("asset://".length) : image.url;
      const url = assetUrls.get(id) ?? `asset://${id}`;
      return `<img src="${escapeHtml(url)}" alt="${escapeHtml(image.alt ?? "")}" style="${theme.image}">`;
    }
    case "thematicBreak":
      return '<hr style="margin:2em 0;border:0;border-top:1px solid #e5e7eb">';
    case "break":
      return "<br>";
    case "table":
      return `<table style="${theme.table}"><tbody>${children(node, theme, assetUrls)}</tbody></table>`;
    case "tableRow":
      return `<tr>${children(node, theme, assetUrls)}</tr>`;
    case "tableCell":
      return `<td style="${theme.cell}">${children(node, theme, assetUrls)}</td>`;
    case "html":
      return leaf(node.value);
    default:
      return children(node, theme, assetUrls);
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
  theme: Theme,
  assetHashes: Map<string, string>,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        renderer: RENDERER_VERSION,
        markdown: article.manuscript.markdown,
        frontmatter: article.manuscript.frontmatter,
        variant,
        theme: theme.id,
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

export function renderWechatArticle(
  article: ParsedArticle,
  variant: PlatformVariant,
  assetUrls: Map<string, string> = new Map(),
  final = false,
  assetHashes: Map<string, string> = new Map(),
): RenderArtifact {
  const theme = themes[variant.theme ?? "default"] ?? themes.default;
  if (!theme) throw new Error("The built-in default WeChat theme is missing.");
  const body = renderNode(article.tree as Root, theme, assetUrls);
  const html = `<section style="${theme.root}">${body}</section>`;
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

export function listWechatThemes(): string[] {
  return Object.keys(themes).sort();
}

export { RENDERER_VERSION };
