import { isAbsolute, relative, resolve } from "node:path";
import type { ArticleListItem, DraftPushPlan, OperationRecord } from "@fafa/application";
import type { AccountConfig } from "@fafa/config";

export interface ProjectSnapshot {
  root: string;
  name: string;
  contentDir: string;
  theme: string;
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

export function injectPreviewCsp(html: string, cspSource: string): string {
  const policy = [
    "default-src 'none'",
    `img-src ${cspSource} data:`,
    `style-src ${cspSource} 'unsafe-inline'`,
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
