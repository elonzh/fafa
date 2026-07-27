export interface CreateExportDocumentOptions {
  title: string;
  articleHtml: string;
  width: number;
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
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(options.title)}</title>
  <style>
    @page { size: A4; margin: 0; }
    *, *::before, *::after { box-sizing: border-box; }
    html, body { margin: 0; min-height: 100%; background: #fff; }
    body { color: #000; }
    main { width: 100%; max-width: ${options.width}px; margin: 0 auto; background: #fff; }
  </style>
</head>
<body>
  <main>${articleHtml}</main>
</body>
</html>
`;
}
