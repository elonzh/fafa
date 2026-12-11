import { readFile } from "node:fs/promises";
import { FaFaError } from "@fafa/domain";
import matter from "gray-matter";
import { isMap, parseDocument, Scalar } from "yaml";
import { withFileLock, writeFileAtomically } from "./file-lock.js";
import { assertCanonicalInsideProject } from "./index.js";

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

function parseFrontmatterDocument(frontmatter: string) {
  const document = parseDocument(frontmatter);
  if (document.errors.length > 0) {
    throw new FaFaError("CONFIG_INVALID", "Article YAML front matter contains syntax errors", {
      errors: document.errors.map((error) => error.message),
    });
  }
  if (document.contents !== null && !isMap(document.contents)) {
    throw new FaFaError("CONFIG_INVALID", "Article YAML front matter must be a mapping");
  }
  return document;
}

function renderUpdatedFrontmatter(
  markdown: string,
  span: FrontmatterSpan,
  mutate: (doc: ReturnType<typeof parseFrontmatterDocument>) => boolean,
): string {
  const doc = parseFrontmatterDocument(span.frontmatter);
  const changed = mutate(doc);
  if (!changed) return markdown;

  let serialized = doc.toString({ lineWidth: 0 });
  if (span.eol === "\r\n") {
    serialized = serialized.replaceAll(/\r?\n/g, "\r\n");
  }
  if (serialized.trim() === "{}") {
    serialized = "";
  }
  if (serialized && !serialized.endsWith(span.eol)) {
    serialized += span.eol;
  }

  const nextMarkdown = `${markdown.slice(0, span.bodyStart)}${serialized}${markdown.slice(span.closingIndex)}`;
  // Verify the updated document can still be parsed cleanly before returning or persisting.
  try {
    matter(nextMarkdown);
  } catch (error) {
    throw new FaFaError("CONFIG_INVALID", "Updated front matter failed round-trip YAML validation", {
      cause: error instanceof Error ? error.message : String(error),
    });
  }
  return nextMarkdown;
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
  const span = locateFrontmatter(markdown);
  return renderUpdatedFrontmatter(markdown, span, (doc) => {
    if (doc.get(field) === normalized) return false;
    const scalar = new Scalar(normalized);
    scalar.type = Scalar.QUOTE_DOUBLE;
    doc.set(field, scalar);
    return true;
  });
}

export function clearArticleFrontmatterField(markdown: string, field: ArticleStyleField): string {
  const span = locateFrontmatter(markdown);
  return renderUpdatedFrontmatter(markdown, span, (doc) => {
    if (!doc.has(field)) return false;
    doc.delete(field);
    return true;
  });
}

export async function updateArticleFrontmatterFile(
  projectRoot: string,
  articlePath: string,
  field: ArticleStyleField,
  value: string | null,
): Promise<{ fullPath: string; changed: boolean }> {
  const canonicalArticle = await assertCanonicalInsideProject(projectRoot, articlePath);
  return withFileLock(canonicalArticle, async () => {
    const current = await readFile(canonicalArticle, "utf8");
    const updated =
      value === null
        ? clearArticleFrontmatterField(current, field)
        : setArticleFrontmatterField(current, field, value);
    if (updated === current) {
      return { fullPath: canonicalArticle, changed: false };
    }
    await writeFileAtomically(canonicalArticle, updated);
    return { fullPath: canonicalArticle, changed: true };
  });
}
