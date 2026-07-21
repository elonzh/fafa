import { isAbsolute, relative, resolve } from "node:path";
import type { ArticleListItem, DraftPushPlan, OperationRecord } from "@fafa/application";
import type { AccountConfig } from "@fafa/config";
import { createVscodeTranslator, type VscodeTranslator } from "./i18n.js";

const defaultTranslator = createVscodeTranslator("zh-CN");

export interface ProjectSnapshot {
  root: string;
  name: string;
  contentDirs: string[];
  theme: string;
  codeTheme: string;
  imageCaption: string;
  articles: ArticleListItem[];
}

export interface ProjectTarget {
  kind: "project";
  root: string;
  name: string;
}

export interface ArticleTarget {
  kind: "article";
  root: string;
  articlePath: string;
  articleId: string;
  name: string;
}

export interface AccountTarget {
  kind: "account";
  account: AccountConfig;
  selected: boolean;
  defaultAccount: boolean;
}

export interface OperationTarget {
  kind: "operation";
  root: string;
  operation: OperationRecord;
}

export interface EmptyTarget {
  kind: "empty";
  label: string;
}

export type ProjectTreeTarget = ProjectTarget | ArticleTarget | EmptyTarget;

export function isPathInside(root: string, candidate: string): boolean {
  const path = relative(resolve(root), resolve(candidate));
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
}

export function deepestProjectRoot(roots: readonly string[], candidate: string): string | undefined {
  return roots
    .filter((root) => isPathInside(root, candidate))
    .sort((left, right) => resolve(right).length - resolve(left).length)[0];
}

export function injectPreviewCsp(html: string, cspSource: string, scriptNonce?: string): string {
  const policy = [
    "default-src 'none'",
    `img-src ${cspSource} data:`,
    `style-src ${cspSource} 'unsafe-inline'`,
    ...(scriptNonce ? [`script-src 'nonce-${scriptNonce}'`] : []),
    "font-src data:",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-src 'none'",
  ].join("; ");
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policy}">`;
  if (/<head(?:\s[^>]*)?>/i.test(html)) {
    return html.replace(/<head(?:\s[^>]*)?>/i, (head) => `${head}\n  ${meta}`);
  }
  return `${meta}\n${html}`;
}

function setFrontmatterString(
  markdown: string,
  field: string,
  value: string,
  label: string,
  t: VscodeTranslator,
): string {
  const reference = value.trim();
  if (!reference) throw new Error(t("frontmatter.empty", { label }));
  const opening = markdown.match(/^(?:\uFEFF)?---[ \t]*(?:\r?\n)/);
  if (!opening) throw new Error(t("frontmatter.opening"));

  const bodyStart = opening[0].length;
  const closingPattern = /^---[ \t]*(?:\r?\n|$)/gm;
  closingPattern.lastIndex = bodyStart;
  const closing = closingPattern.exec(markdown);
  if (!closing) throw new Error(t("frontmatter.closing"));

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
  t: VscodeTranslator = defaultTranslator,
): string {
  return setFrontmatterString(markdown, "theme", theme, t("label.articleTheme"), t);
}

export function setFrontmatterCodeTheme(
  markdown: string,
  codeTheme: string,
  t: VscodeTranslator = defaultTranslator,
): string {
  return setFrontmatterString(markdown, "codeTheme", codeTheme, t("label.codeTheme"), t);
}

export function setFrontmatterImageCaption(
  markdown: string,
  imageCaption: string,
  t: VscodeTranslator = defaultTranslator,
): string {
  return setFrontmatterString(markdown, "imageCaption", imageCaption, t("label.imageCaption"), t);
}

export function draftPlanSummary(plan: DraftPushPlan, t: VscodeTranslator = defaultTranslator): string {
  const action = plan.action === "create" ? t("draft.create") : t("draft.update");
  return t("draft.planSummary", {
    action,
    uploads: plan.uploads,
    reused: plan.reusedUploads,
  });
}

export function operationLabel(operation: OperationRecord, t: VscodeTranslator = defaultTranslator): string {
  const status =
    operation.status === "succeeded"
      ? t("status.success")
      : operation.status === "failed"
        ? t("status.failed")
        : t("status.running");
  return `${status} · ${operation.type}`;
}

export function shortHash(hash: string): string {
  return hash.slice(0, 10);
}
