import type { ArticleListItem, DraftPushPlan, OperationRecord } from "@fafa/application";
import type { AccountConfig } from "@fafa/config";
import type { Diagnostic, DraftReceipt } from "@fafa/domain";

export interface DesktopBuild {
  articleId: string;
  accountId: string;
  title: string;
  sourcePath: string;
  buildHash: string;
  previewHtml: string;
  diagnostics: Diagnostic[];
}

export interface ProjectSnapshot {
  root: string;
  articles: ArticleListItem[];
  accounts: AccountConfig[];
  defaultAccount?: string;
  operations: OperationRecord[];
}

export interface RecentProject {
  path: string;
  openedAt: string;
}

export interface SaveAccountInput {
  id: string;
  name: string;
  appId: string;
  appSecret?: string;
  test: boolean;
}

export interface DesktopApi {
  chooseProject(): Promise<string | undefined>;
  openProject(path: string): Promise<ProjectSnapshot>;
  listRecentProjects(): Promise<RecentProject[]>;
  forgetRecentProject(path: string): Promise<RecentProject[]>;
  refreshProject(): Promise<ProjectSnapshot>;
  listAccounts(): Promise<{ accounts: AccountConfig[]; defaultAccount?: string }>;
  build(article: string, account?: string): Promise<DesktopBuild>;
  planDraft(article: string, account?: string): Promise<DraftPushPlan>;
  pushDraft(article: string, account?: string): Promise<DraftReceipt>;
  listOperations(): Promise<OperationRecord[]>;
  saveAccount(input: SaveAccountInput): Promise<AccountConfig>;
  removeAccount(id: string): Promise<void>;
  probeAccount(id: string): Promise<{ ok: boolean; draftApi: boolean; checkedAt: string }>;
  openSource(article: string): Promise<void>;
  onProjectChanged(listener: () => void): () => void;
}

export interface IpcSuccess<T> {
  ok: true;
  data: T;
}

export interface IpcFailure {
  ok: false;
  error: { code: string; message: string };
}

export type IpcResult<T> = IpcSuccess<T> | IpcFailure;
