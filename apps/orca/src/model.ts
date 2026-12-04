import { isAbsolute, relative, resolve } from "node:path";
import { FaFaError } from "@fafa/domain";
import { createOrcaTranslator, type OrcaTranslator } from "./panel-i18n.ts";

const defaultTranslator = createOrcaTranslator("zh-CN");

export const PREVIEW_INLINE_BYTE_LIMIT = 650_000;
export const PREVIEW_CHUNK_CHAR_SIZE = 240_000;
export const EXPORT_INLINE_BYTE_LIMIT = 550_000;

export function isPathInside(root: string, candidate: string): boolean {
  const path = relative(resolve(root), resolve(candidate));
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
}

export function deepestProjectRoot(roots: readonly string[], candidate: string): string | undefined {
  return roots
    .filter((root) => isPathInside(root, candidate))
    .sort((left, right) => resolve(right).length - resolve(left).length)[0];
}

export function shortHash(hash: string): string {
  return hash.slice(0, 10);
}

export function chunkText(value: string, chunkSize = PREVIEW_CHUNK_CHAR_SIZE): string[] {
  if (!value) return [""];
  const chunks: string[] = [];
  for (let offset = 0; offset < value.length; offset += chunkSize) {
    chunks.push(value.slice(offset, offset + chunkSize));
  }
  return chunks;
}

export function isMissingBrowserError(error: unknown): boolean {
  return error instanceof FaFaError && error.code === "BROWSER_NOT_FOUND";
}

function setFrontmatterString(
  markdown: string,
  field: string,
  value: string,
  label: string,
  t: OrcaTranslator,
): string {
  const reference = value.trim();
  if (!reference) throw new FaFaError("CONFIG_INVALID", t("frontmatter.empty", { label }));
  const opening = markdown.match(/^(?:\uFEFF)?---[ \t]*(?:\r?\n)/);
  if (!opening) throw new FaFaError("CONFIG_INVALID", t("frontmatter.opening"));

  const bodyStart = opening[0].length;
  const closingPattern = /^---[ \t]*(?:\r?\n|$)/gm;
  closingPattern.lastIndex = bodyStart;
  const closing = closingPattern.exec(markdown);
  if (!closing) throw new FaFaError("CONFIG_INVALID", t("frontmatter.closing"));

  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  const frontmatter = markdown.slice(bodyStart, closing.index);
  const encoded = JSON.stringify(reference);
  const fieldLine = new RegExp(`^${field}[ \\t]*:[^\\r\\n]*(?:\\r?\\n|$)`, "m");
  const updated = fieldLine.test(frontmatter)
    ? frontmatter.replace(fieldLine, (line) => `${field}: ${encoded}${line.endsWith(eol) ? eol : ""}`)
    : `${frontmatter}${frontmatter && !frontmatter.endsWith(eol) ? eol : ""}${field}: ${encoded}${eol}`;
  return `${markdown.slice(0, bodyStart)}${updated}${markdown.slice(closing.index)}`;
}

export function setFrontmatterTheme(
  markdown: string,
  theme: string,
  t: OrcaTranslator = defaultTranslator,
): string {
  return setFrontmatterString(markdown, "theme", theme, t("label.articleTheme"), t);
}

export function setFrontmatterCodeTheme(
  markdown: string,
  codeTheme: string,
  t: OrcaTranslator = defaultTranslator,
): string {
  return setFrontmatterString(markdown, "codeTheme", codeTheme, t("label.codeTheme"), t);
}

export function setFrontmatterImageCaption(
  markdown: string,
  imageCaption: string,
  t: OrcaTranslator = defaultTranslator,
): string {
  return setFrontmatterString(markdown, "imageCaption", imageCaption, t("label.imageCaption"), t);
}
