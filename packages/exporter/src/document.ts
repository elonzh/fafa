import type { ExportAppearance } from "./filename.js";

export interface CreateExportDocumentOptions {
  title: string;
  articleHtml: string;
  width: number;
  appearance?: ExportAppearance;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function removeSourceLocations(articleHtml: string): string {
  return articleHtml.replace(/\sdata-fafa-line=(?:"[^"]*"|'[^']*')/gu, "");
}

export function createExportDocument(options: CreateExportDocumentOptions): string {
  const articleHtml = removeSourceLocations(options.articleHtml);
  const appearance = options.appearance ?? "day";
  const night = appearance === "night";
  const canvas = night ? "#111827" : "#fff";
  const bodyPadding = night ? "24px 16px" : "0";
  const mobileBodyPadding = night ? "16px 12px" : "0";
  const minHeight = night ? "calc(100vh - 48px)" : "100vh";
  return `<!doctype html>
<html lang="zh-CN" data-fafa-appearance="${appearance}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(options.title)}</title>
  <style>
    @page { size: A4; margin: 0; }
    *, *::before, *::after { box-sizing: border-box; }
    html, body { margin: 0; min-height: 100%; background: ${canvas}; }
    body { padding: ${bodyPadding}; color: #000; color-scheme: light; }
    main { display: flow-root; width: 100%; max-width: ${options.width}px; min-height: ${minHeight}; margin: 0 auto; padding: 24px; background: #fff; }
    @media (max-width: 480px) { body { padding: ${mobileBodyPadding}; } main { padding: 20px; } }
  </style>
</head>
<body>
  <main>${articleHtml}</main>
</body>
</html>
`;
}
