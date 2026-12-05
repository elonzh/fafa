import { readFile, realpath, rename, writeFile } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { FaFaError } from "@fafa/domain";
import { resolveInsideProject } from "./index.js";

export type ArticleStyleField = "theme" | "codeTheme" | "imageCaption";

interface FrontmatterSpan {
  bodyStart: number;
  closingIndex: number;
  eol: "\r\n" | "\n";
  frontmatter: string;
}

function locateFrontmatter(markdown: string): FrontmatterSpan {
  const opening = markdown.match(/^(?:\uFEFF)?---[ \t]*(?:\r?\n)/);
  if (!opening) {
    throw new FaFaError("CONFIG_INVALID", "Article is missing opening YAML front matter (---)");
  }
  const bodyStart = opening[0].length;
  const closingPattern = /^---[ \t]*(?:\r?\n|$)/gm;
  closingPattern.lastIndex = bodyStart;
  const closing = closingPattern.exec(markdown);
  if (!closing) {
    throw new FaFaError("CONFIG_INVALID", "Article YAML front matter is missing closing delimiter (---)");
  }
  return {
    bodyStart,
    closingIndex: closing.index,
    eol: markdown.includes("\r\n") ? "\r\n" : "\n",
    frontmatter: markdown.slice(bodyStart, closing.index),
  };
}

export function setArticleFrontmatterField(
  markdown: string,
  field: ArticleStyleField,
  value: string,
): string {
  const normalized = value.trim();
  if (!normalized) {
    throw new FaFaError("CONFIG_INVALID", `Front matter field "${field}" cannot be empty`);
  }
  const { bodyStart, closingIndex, eol, frontmatter } = locateFrontmatter(markdown);
  const encoded = JSON.stringify(normalized);
  const fieldLine = new RegExp(`^${field}[ \\t]*:[^\\r\\n]*(?:\\r?\\n|$)`, "m");
  const updated = fieldLine.test(frontmatter)
    ? frontmatter.replace(fieldLine, (line) => `${field}: ${encoded}${line.endsWith(eol) ? eol : ""}`)
    : `${frontmatter}${frontmatter && !frontmatter.endsWith(eol) ? eol : ""}${field}: ${encoded}${eol}`;
  return `${markdown.slice(0, bodyStart)}${updated}${markdown.slice(closingIndex)}`;
}

export function clearArticleFrontmatterField(markdown: string, field: ArticleStyleField): string {
  const { bodyStart, closingIndex, frontmatter } = locateFrontmatter(markdown);
  const fieldLine = new RegExp(`^${field}[ \\t]*:[^\\r\\n]*(?:\\r?\\n|$)`, "gm");
  if (!fieldLine.test(frontmatter)) return markdown;
  const updated = frontmatter.replace(fieldLine, "");
  return `${markdown.slice(0, bodyStart)}${updated}${markdown.slice(closingIndex)}`;
}

export async function updateArticleFrontmatterFile(
  projectRoot: string,
  articlePath: string,
  field: ArticleStyleField,
  value: string | null,
): Promise<{ fullPath: string; changed: boolean }> {
  const fullPath = resolveInsideProject(projectRoot, articlePath);
  const [canonicalRoot, canonicalArticle] = await Promise.all([
    realpath(resolve(projectRoot)),
    realpath(fullPath),
  ]);
  const rel = relative(canonicalRoot, canonicalArticle);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new FaFaError("CONFIG_INVALID", `Path escapes project root: ${articlePath}`);
  }

  const current = await readFile(canonicalArticle, "utf8");
  const updated =
    value === null
      ? clearArticleFrontmatterField(current, field)
      : setArticleFrontmatterField(current, field, value);
  if (updated === current) {
    return { fullPath: canonicalArticle, changed: false };
  }

  const tempPath = `${canonicalArticle}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tempPath, updated, "utf8");
  await rename(tempPath, canonicalArticle);
  return { fullPath: canonicalArticle, changed: true };
}
