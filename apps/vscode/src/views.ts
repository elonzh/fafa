import { basename, join } from "node:path";
import type { OperationRecord } from "@fafa/application";
import type { AccountConfig, PublicUserConfig } from "@fafa/config";
import * as vscode from "vscode";
import {
  type AccountTarget,
  type ArticleTarget,
  type EmptyTarget,
  operationLabel,
  type OperationTarget,
  type ProjectSnapshot,
  type ProjectTarget,
  type ProjectTreeTarget,
} from "./model.js";

function empty(label: string): EmptyTarget {
  return { kind: "empty", label };
}

export class ProjectTreeProvider implements vscode.TreeDataProvider<ProjectTreeTarget> {
  private readonly emitter = new vscode.EventEmitter<ProjectTreeTarget | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;

  constructor(
    private readonly load: () => Promise<ProjectSnapshot[]>,
    private readonly activeRoot: () => string | undefined,
  ) {}

  refresh(): void {
    this.emitter.fire(undefined);
  }

  getTreeItem(element: ProjectTreeTarget): vscode.TreeItem {
    if (element.kind === "empty") {
      const item = new vscode.TreeItem(element.label);
      item.iconPath = new vscode.ThemeIcon("info");
      return item;
    }
    if (element.kind === "project") {
      const item = new vscode.TreeItem(element.name, vscode.TreeItemCollapsibleState.Expanded);
      item.contextValue = "fafa.project";
      if (element.root === this.activeRoot()) item.description = "当前目录";
      item.tooltip = element.root;
      item.iconPath = new vscode.ThemeIcon("folder");
      item.command = {
        command: "fafa.selectProject",
        title: "选择工作区目录",
        arguments: [element],
      };
      return item;
    }

    const resourceUri = vscode.Uri.file(join(element.root, element.articlePath));
    const item = new vscode.TreeItem(element.name);
    item.contextValue = "fafa.article";
    item.description = element.articlePath;
    item.tooltip = `${element.articleId}\n${resourceUri.fsPath}`;
    item.resourceUri = resourceUri;
    item.iconPath = new vscode.ThemeIcon("markdown");
    item.command = { command: "fafa.openArticle", title: "打开源文稿", arguments: [element] };
    return item;
  }

  async getChildren(element?: ProjectTreeTarget): Promise<ProjectTreeTarget[]> {
    if (element?.kind === "article" || element?.kind === "empty") return [];
    const projects = await this.load();
    if (!element) {
      if (!projects.length) return [];
      if ((vscode.workspace.workspaceFolders?.length ?? 0) === 1) {
        return this.articleTargets(projects[0]!);
      }
      return projects.map<ProjectTarget>((project) => ({
        kind: "project",
        root: project.root,
        name: project.name,
      }));
    }
    const project = projects.find((candidate) => candidate.root === element.root);
    if (!project) return [];
    return this.articleTargets(project);
  }

  private articleTargets(project: ProjectSnapshot): ProjectTreeTarget[] {
    return project.articles.length
      ? project.articles.map<ArticleTarget>((article) => ({
          kind: "article",
          root: project.root,
          articlePath: article.path,
          articleId: article.id,
          name: article.name,
        }))
      : [empty("尚无带 title 的 Markdown 源文稿")];
  }
}

export class AccountTreeProvider implements vscode.TreeDataProvider<AccountTarget | EmptyTarget> {
  private readonly emitter = new vscode.EventEmitter<AccountTarget | EmptyTarget | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;

  constructor(
    private readonly load: () => Promise<PublicUserConfig>,
    private readonly selectedAccount: () => string | undefined,
  ) {}

  refresh(): void {
    this.emitter.fire(undefined);
  }

  getTreeItem(element: AccountTarget | EmptyTarget): vscode.TreeItem {
    if (element.kind === "empty") {
      const item = new vscode.TreeItem(element.label);
      item.iconPath = new vscode.ThemeIcon("info");
      return item;
    }
    const { account } = element;
    const item = new vscode.TreeItem(account.name);
    item.contextValue = "fafa.account";
    item.description = [
      account.appId,
      element.selected ? "当前投递账号" : element.defaultAccount ? "默认账号" : "",
      account.test ? "测试" : "",
    ]
      .filter(Boolean)
      .join(" · ");
    item.tooltip = `${account.id}\n${account.appId}\n凭据已配置`;
    item.iconPath = new vscode.ThemeIcon(element.selected ? "account-filled" : "account");
    item.command = { command: "fafa.selectAccount", title: "选择投递账号", arguments: [element] };
    return item;
  }

  async getChildren(): Promise<Array<AccountTarget | EmptyTarget>> {
    const config = await this.load();
    const selected = this.selectedAccount();
    return config.accounts.length
      ? config.accounts.map((account: AccountConfig) => ({
          kind: "account" as const,
          account,
          selected: account.id === selected,
          defaultAccount: account.id === config.defaultAccount,
        }))
      : [empty("尚未配置公众号账号")];
  }
}

export class OperationsTreeProvider implements vscode.TreeDataProvider<OperationTarget | EmptyTarget> {
  private readonly emitter = new vscode.EventEmitter<OperationTarget | EmptyTarget | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;

  constructor(private readonly load: () => Promise<{ root?: string; operations: OperationRecord[] }>) {}

  refresh(): void {
    this.emitter.fire(undefined);
  }

  getTreeItem(element: OperationTarget | EmptyTarget): vscode.TreeItem {
    if (element.kind === "empty") {
      const item = new vscode.TreeItem(element.label);
      item.iconPath = new vscode.ThemeIcon("info");
      return item;
    }
    const { operation } = element;
    const item = new vscode.TreeItem(operationLabel(operation));
    item.contextValue = "fafa.operation";
    item.description = new Date(operation.startedAt).toLocaleString();
    item.tooltip = [
      operation.id,
      operation.articleId ? `源文稿：${operation.articleId}` : "",
      operation.accountId ? `账号：${operation.accountId}` : "",
      operation.errorMessage ?? "",
    ]
      .filter(Boolean)
      .join("\n");
    item.iconPath = new vscode.ThemeIcon(
      operation.status === "succeeded"
        ? "pass-filled"
        : operation.status === "failed"
          ? "error"
          : "loading~spin",
    );
    item.command = { command: "fafa.showOperation", title: "查看操作详情", arguments: [element] };
    return item;
  }

  async getChildren(): Promise<Array<OperationTarget | EmptyTarget>> {
    const { root, operations } = await this.load();
    if (!root) return [empty("请先初始化或选择工作区目录")];
    return operations.length
      ? operations.map((operation) => ({ kind: "operation" as const, root, operation }))
      : [empty("尚无草稿投递记录")];
  }
}

export function projectDisplayName(root: string): string {
  return basename(root) || root;
}
