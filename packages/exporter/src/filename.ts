import { createHash } from "node:crypto";

export const EXPORT_FORMATS = ["html", "pdf", "png"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export const EXPORT_APPEARANCES = ["day", "night"] as const;
export type ExportAppearance = (typeof EXPORT_APPEARANCES)[number];

const MAX_STEM_UTF8_BYTES = 180;

function truncateUtf8Stem(stem: string, original: string): string {
  if (Buffer.byteLength(stem, "utf8") <= MAX_STEM_UTF8_BYTES) return stem;
  const suffix = `-${createHash("sha256").update(original).digest("hex").slice(0, 8)}`;
  const budget = MAX_STEM_UTF8_BYTES - Buffer.byteLength(suffix, "utf8");
  let truncated = "";
  let bytes = 0;
  for (const character of stem) {
    const charBytes = Buffer.byteLength(character, "utf8");
    if (bytes + charBytes > budget) break;
    truncated += character;
    bytes += charBytes;
  }
  const cleaned = truncated.replace(/[. -]+$/gu, "") || "article";
  return `${cleaned}${suffix}`;
}

export function safeFilename(value: string): string {
  let stem = value
    .normalize("NFC")
    .replaceAll(/[\p{Cc}<>:"/\\|?*]+/gu, "-")
    .replace(/[. ]+$/gu, "");
  if (!stem || stem === "." || stem === "..") stem = "article";
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(stem)) stem = `_${stem}`;
  return truncateUtf8Stem(stem, value);
}

export function exportFilename(
  articleId: string,
  format: ExportFormat,
  appearance: ExportAppearance = "day",
): string {
  const suffix = appearance === "night" ? "-night" : "";
  return `${safeFilename(articleId)}${suffix}.${format}`;
}
