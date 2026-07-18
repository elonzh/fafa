import { isAbsolute, relative, resolve } from "node:path";
import type { ArticleListItem, DraftPushPlan, OperationRecord } from "@fafa/application";
import type { AccountConfig } from "@fafa/config";

export interface ProjectSnapshot {
  root: string;
  name: string;
  contentDir: string;
  theme: string;
  codeTheme: string;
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

function setFrontmatterString(markdown: string, field: string, value: string, label: string): string {
  const reference = value.trim();
  if (!reference) throw new Error(`${label}不能为空`);
  const opening = markdown.match(/^(?:\uFEFF)?---[ \t]*(?:\r?\n)/);
  if (!opening) throw new Error("源文稿必须以 YAML front matter 开头");

  const bodyStart = opening[0].length;
  const closingPattern = /^---[ \t]*(?:\r?\n|$)/gm;
  closingPattern.lastIndex = bodyStart;
  const closing = closingPattern.exec(markdown);
  if (!closing) throw new Error("源文稿的 YAML front matter 缺少结束分隔符");

  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  const frontmatter = markdown.slice(bodyStart, closing.index);
  const encoded = JSON.stringify(reference);
  const fieldLine = new RegExp(`^${field}[ \\t]*:[^\\r\\n]*(?:\\r?\\n|$)`, "m");
  const updated = fieldLine.test(frontmatter)
    ? frontmatter.replace(fieldLine, (line) => `${field}: ${encoded}${line.endsWith(eol) ? eol : ""}`)
    : `${frontmatter}${frontmatter && !frontmatter.endsWith(eol) ? eol : ""}${field}: ${encoded}${eol}`;
  return `${markdown.slice(0, bodyStart)}${updated}${markdown.slice(closing.index)}`;
}

export function setFrontmatterTheme(markdown: string, theme: string): string {
  return setFrontmatterString(markdown, "theme", theme, "文章主题");
}

export function setFrontmatterCodeTheme(markdown: string, codeTheme: string): string {
  return setFrontmatterString(markdown, "codeTheme", codeTheme, "代码高亮主题");
}

export function draftPlanSummary(plan: DraftPushPlan): string {
  const action = plan.action === "create" ? "新建" : "更新";
  return `${action}草稿；上传 ${plan.uploads} 个素材，复用 ${plan.reusedUploads} 个素材`;
}

export function operationLabel(operation: OperationRecord): string {
  const status =
    operation.status === "succeeded" ? "成功" : operation.status === "failed" ? "失败" : "进行中";
  return `${status} · ${operation.type}`;
}

export function shortHash(hash: string): string {
  return hash.slice(0, 10);
}
