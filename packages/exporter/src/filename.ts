export const EXPORT_FORMATS = ["html", "pdf", "png"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export const EXPORT_APPEARANCES = ["day", "night"] as const;
export type ExportAppearance = (typeof EXPORT_APPEARANCES)[number];

export function safeFilename(value: string): string {
  let stem = value
    .normalize("NFC")
    .replaceAll(/[\p{Cc}<>:"/\\|?*]+/gu, "-")
    .replace(/[. ]+$/gu, "");
  if (!stem || stem === "." || stem === "..") stem = "article";
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(stem)) stem = `_${stem}`;
  return stem;
}

export function exportFilename(
  articleId: string,
  format: ExportFormat,
  appearance: ExportAppearance = "day",
): string {
  const suffix = appearance === "night" ? "-night" : "";
  return `${safeFilename(articleId)}${suffix}.${format}`;
}
