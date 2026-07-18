import { basename } from "node:path";
import { hasErrors, FaFaError } from "@fafa/domain";
import * as vscode from "vscode";
import {
  type AccountTarget,
  type ArticleTarget,
  draftPlanSummary,
  type OperationTarget,
  type ProjectTarget,
  shortHash,
} from "./model.js";
import { PreviewManager } from "./preview.js";
import { AccountTreeProvider, OperationsTreeProvider, ProjectTreeProvider } from "./views.js";
import { FaFaWorkspace } from "./workspace.js";

type ProjectCommandArgument = ProjectTarget | ArticleTarget | vscode.Uri | undefined;
type ArticleCommandArgument = ArticleTarget | vscode.Uri | undefined;

function register<Arguments extends unknown[]>(
  context: vscode.ExtensionContext,
  workspace: FaFaWorkspace,
  command: string,
  action: (...arguments_: Arguments) => Promise<void> | void,
): void {
  context.subscriptions.push(
    vscode.commands.registerCommand(command, (...arguments_: Arguments) =>
      Promise.resolve(action(...arguments_)).catch((error: unknown) => workspace.reportError(error)),
    ),
  );
}

async function withProgress<T>(title: string, action: () => Promise<T>): Promise<T> {
  return vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title, cancellable: false },
    action,
  );
}

async function requireTrustedWorkspace(): Promise<boolean> {
  if (vscode.workspace.isTrusted) return true;
  const choice = await vscode.window.showWarningMessage(
    "FaFa 需要读取并处理当前工作区目录中的 Markdown、素材和主题；请先信任当前工作区。",
    "管理工作区信任",
  );
  if (choice) await vscode.commands.executeCommand("workbench.trust.manage");
  return false;
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  process.env.FAFA_INTERNAL_THEMES_DIR = context.asAbsolutePath("themes");

  const output = vscode.window.createOutputChannel("FaFa", { log: true });
  const diagnostics = vscode.languages.createDiagnosticCollection("fafa");
  const workspace = new FaFaWorkspace(context, output, diagnostics);
  const previews = new PreviewManager({
    changeTheme: async (target, reference) => {
      if (!(await requireTrustedWorkspace())) {
        throw new FaFaError("CONFIG_INVALID", "切换文章主题需要先信任当前工作区");
      }
      return workspace.setArticleTheme(target, reference);
    },
    chooseTheme: async (target) => {
      if (!(await requireTrustedWorkspace())) return undefined;
      return workspace.selectArticleTheme(target);
    },
    changeCodeTheme: async (target, reference) => {
      if (!(await requireTrustedWorkspace())) {
        throw new FaFaError("CONFIG_INVALID", "切换代码高亮主题需要先信任当前工作区");
      }
      return workspace.setArticleCodeTheme(target, reference);
    },
    chooseCodeTheme: async (target) => {
      if (!(await requireTrustedWorkspace())) return undefined;
      return workspace.selectArticleCodeTheme(target);
    },
    planDraft: (target) => planDraftTarget(target),
    pushDraft: (target) => pushDraftTarget(target),
    revealSource: (target, line) => workspace.revealArticleLine(target, line),
    reportError: (error) => workspace.reportError(error),
  });
  const projects = new ProjectTreeProvider(
    () => workspace.listProjects(),
    () => workspace.activeProjectRoot,
  );
  const accounts = new AccountTreeProvider(
    () => workspace.listAccounts(),
    () => workspace.selectedAccountId(),
  );
  const operations = new OperationsTreeProvider(() => workspace.listOperations());
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  status.name = "FaFa 当前工作区目录";

  function refreshViews(): void {
    projects.refresh();
    accounts.refresh();
    operations.refresh();
    const root = workspace.activeProjectRoot;
    const folderName = root
      ? (vscode.workspace.getWorkspaceFolder(vscode.Uri.file(root))?.name ?? basename(root))
      : undefined;
    status.command = root ? "fafa.selectProject" : "fafa.initializeLibrary";
    status.text = root
      ? `$(folder-active) FaFa: ${folderName}${workspace.selectedAccountId() ? ` · ${workspace.selectedAccountId()}` : ""}`
      : "$(folder) FaFa";
    status.tooltip = root
      ? `工作区目录：${root}\n投递账号：${workspace.selectedAccountId() ?? "未选择"}`
      : "初始化当前打开目录";
    status.show();
  }

  async function resolveArticleTarget(argument?: ArticleCommandArgument): Promise<ArticleTarget | undefined> {
    const usableArgument =
      argument &&
      typeof argument === "object" &&
      (("scheme" in argument && "fsPath" in argument) || ("kind" in argument && argument.kind === "article"))
        ? argument
        : undefined;
    return workspace.resolveArticle(usableArgument ?? previews.activeTarget());
  }

  async function planDraftTarget(target: ArticleTarget): Promise<string> {
    if (!(await requireTrustedWorkspace())) return "工作区未受信任";
    const accountId = await workspace.deliveryAccount(target.root);
    if (!accountId) return "未选择投递账号";
    const plan = await withProgress("正在执行无副作用的草稿投递预检…", () =>
      workspace.planDraft(target, accountId),
    );
    if (hasErrors(plan.diagnostics)) {
      throw new FaFaError("CHECK_FAILED", "草稿投递预检未通过", {
        diagnostics: plan.diagnostics,
      });
    }
    output.appendLine(JSON.stringify({ command: "draft.push.dry-run", ...plan }, null, 2));
    const summary = `预检通过：账号 ${plan.accountId}，${draftPlanSummary(plan)}，构建 ${shortHash(plan.buildHash)}。未执行远端操作。`;
    void vscode.window.showInformationMessage(summary, "查看输出").then((choice) => {
      if (choice) output.show(true);
    });
    return summary;
  }

  async function pushDraftTarget(target: ArticleTarget): Promise<string> {
    if (!(await requireTrustedWorkspace())) return "工作区未受信任";
    const accountId = await workspace.deliveryAccount(target.root);
    if (!accountId) return "未选择投递账号";
    const plan = await withProgress("正在执行无副作用的草稿投递预检…", () =>
      workspace.planDraft(target, accountId),
    );
    if (hasErrors(plan.diagnostics)) {
      throw new FaFaError("CHECK_FAILED", "草稿投递预检未通过", {
        diagnostics: plan.diagnostics,
      });
    }
    output.appendLine(JSON.stringify({ command: "draft.push.dry-run", ...plan }, null, 2));
    const confirmation = await vscode.window.showWarningMessage(
      `账号 ${plan.accountId}：${draftPlanSummary(plan)}。这会写入微信公众号草稿箱，但不会正式发布。`,
      { modal: true, detail: `源文稿：${target.name}\n构建：${plan.buildHash}` },
      "确认投递到草稿箱",
    );
    if (confirmation !== "确认投递到草稿箱") return "已取消同步";

    const currentPlan = await withProgress("正在确认源文稿和素材没有变化…", () =>
      workspace.planDraft(target, accountId),
    );
    if (currentPlan.buildHash !== plan.buildHash) {
      throw new FaFaError("STALE_BUILD", "确认期间源文稿、共享片段、素材或主题已经变化，请重新预检");
    }
    const receipt = await withProgress("正在创建或更新公众号草稿…", () =>
      workspace.pushDraft(target, accountId),
    );
    output.appendLine(JSON.stringify({ command: "draft.push", ...receipt }, null, 2));
    workspace.notifyChanged();
    const summary = `${receipt.action === "created" ? "已创建" : "已更新"}公众号草稿 ${receipt.mediaId}。文章尚未发布，请到公众号后台审核并手动发布。`;
    void vscode.window.showInformationMessage(summary, "查看回执").then((choice) => {
      if (choice) output.show(true);
    });
    return summary;
  }

  context.subscriptions.push(
    output,
    diagnostics,
    workspace,
    previews,
    status,
    vscode.window.registerTreeDataProvider("fafa.articles", projects),
    vscode.window.registerTreeDataProvider("fafa.accounts", accounts),
    vscode.window.registerTreeDataProvider("fafa.operations", operations),
    workspace.onDidChange(refreshViews),
  );

  register(context, workspace, "fafa.initializeLibrary", () => workspace.initializeLibrary());
  register(context, workspace, "fafa.refresh", async () => {
    await workspace.refreshProjects();
    refreshViews();
  });
  register(context, workspace, "fafa.selectProject", (argument: ProjectCommandArgument) =>
    workspace.selectProject(argument),
  );
  register(context, workspace, "fafa.openConfig", (argument: ProjectCommandArgument) =>
    workspace.openConfig(argument),
  );
  register(context, workspace, "fafa.openArticle", (argument: ArticleCommandArgument) =>
    workspace.openArticle(argument),
  );
  register(context, workspace, "fafa.selectArticleTheme", async (argument: ArticleCommandArgument) => {
    if (!(await requireTrustedWorkspace())) return;
    const target = await resolveArticleTarget(argument);
    if (!target) return;
    const build = await workspace.selectArticleTheme(target);
    if (build) previews.updateOpen(target.root, target.articlePath, build);
  });
  register(context, workspace, "fafa.selectTheme", async (argument: ProjectCommandArgument) => {
    if (!(await requireTrustedWorkspace())) return;
    await workspace.selectTheme(argument);
    await refreshOpenPreviews(workspace.activeProjectRoot);
  });
  register(context, workspace, "fafa.selectArticleCodeTheme", async (argument: ArticleCommandArgument) => {
    if (!(await requireTrustedWorkspace())) return;
    const target = await resolveArticleTarget(argument);
    if (!target) return;
    const build = await workspace.selectArticleCodeTheme(target);
    if (build) previews.updateOpen(target.root, target.articlePath, build);
  });
  register(context, workspace, "fafa.selectCodeTheme", async (argument: ProjectCommandArgument) => {
    if (!(await requireTrustedWorkspace())) return;
    await workspace.selectCodeTheme(argument);
    await refreshOpenPreviews(workspace.activeProjectRoot);
  });
  register(context, workspace, "fafa.selectAccount", (argument: AccountTarget | undefined) =>
    workspace.selectAccount(argument),
  );
  register(context, workspace, "fafa.addAccount", () => workspace.saveAccount());
  register(context, workspace, "fafa.editAccount", (argument: AccountTarget | undefined) =>
    workspace.saveAccount(argument),
  );
  register(context, workspace, "fafa.probeAccount", (argument: AccountTarget | undefined) =>
    withProgress("正在探测公众号 Token 与草稿接口…", () => workspace.probeAccount(argument)),
  );
  register(context, workspace, "fafa.removeAccount", (argument: AccountTarget | undefined) =>
    workspace.removeAccount(argument),
  );
  register(context, workspace, "fafa.showOperation", (argument: OperationTarget) => {
    if (argument?.kind === "operation") workspace.showOperation(argument.root, argument.operation);
  });

  register(context, workspace, "fafa.checkArticle", async (argument: ArticleCommandArgument) => {
    if (!(await requireTrustedWorkspace())) return;
    const target = await resolveArticleTarget(argument);
    if (!target) return;
    const build = await withProgress(`正在校验 ${target.name}…`, () => workspace.build(target));
    previews.updateOpen(target.root, target.articlePath, build);
    if (hasErrors(build.artifact.diagnostics)) {
      void vscode.window
        .showWarningMessage("源文稿校验未通过，详情已写入 Problems。", "打开 Problems")
        .then((choice) => {
          if (choice) void vscode.commands.executeCommand("workbench.actions.view.problems");
        });
      return;
    }
    void vscode.window.setStatusBarMessage(
      `$(pass-filled) FaFa 校验通过：${target.name} · ${shortHash(build.artifact.buildHash)}`,
      5000,
    );
  });

  register(context, workspace, "fafa.previewArticle", async (argument: ArticleCommandArgument) => {
    if (!(await requireTrustedWorkspace())) return;
    const target = await resolveArticleTarget(argument);
    if (!target) return;
    const build = await withProgress(`正在生成 ${target.name} 的微信预览…`, () => workspace.build(target));
    if (hasErrors(build.artifact.diagnostics)) {
      throw new FaFaError("CHECK_FAILED", "源文稿校验未通过，无法生成预览", {
        diagnostics: build.artifact.diagnostics,
      });
    }
    previews.open(target, build);
  });

  register(context, workspace, "fafa.planDraft", async (argument: ArticleCommandArgument) => {
    const target = await resolveArticleTarget(argument);
    if (!target) return;
    await planDraftTarget(target);
  });

  register(context, workspace, "fafa.pushDraft", async (argument: ArticleCommandArgument) => {
    const target = await resolveArticleTarget(argument);
    if (!target) return;
    await pushDraftTarget(target);
  });

  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  function scheduleProjectRefresh(): void {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      void workspace.refreshProjects().catch((error: unknown) => workspace.reportError(error, false));
    }, 250);
  }

  const configWatcher = vscode.workspace.createFileSystemWatcher("fafa.config.yaml");
  const contentWatcher = vscode.workspace.createFileSystemWatcher(
    "**/*.{md,css,png,jpg,jpeg,gif,webp,svg,yaml,yml}",
  );
  context.subscriptions.push(
    configWatcher,
    contentWatcher,
    configWatcher.onDidCreate(scheduleProjectRefresh),
    configWatcher.onDidChange(scheduleProjectRefresh),
    configWatcher.onDidDelete(scheduleProjectRefresh),
    contentWatcher.onDidCreate(() => workspace.notifyChanged()),
    contentWatcher.onDidChange(() => workspace.notifyChanged()),
    contentWatcher.onDidDelete(() => workspace.notifyChanged()),
    vscode.workspace.onDidChangeWorkspaceFolders(scheduleProjectRefresh),
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      void workspace
        .followEditor(editor?.document.uri)
        .catch((error: unknown) => workspace.reportError(error, false));
    }),
    vscode.window.onDidChangeTextEditorVisibleRanges((event) => {
      if (event.textEditor.document.uri.scheme !== "file") return;
      const range = event.visibleRanges[0];
      if (range) previews.syncFromEditor(event.textEditor.document.uri.fsPath, range.start.line + 1);
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("fafa")) workspace.notifyChanged();
    }),
    vscode.workspace.onDidSaveTextDocument((document) => {
      void handleSavedDocument(document).catch((error: unknown) => workspace.reportError(error, false));
    }),
  );

  async function refreshOpenPreviews(root: string | undefined): Promise<void> {
    if (!root) return;
    for (const articlePath of previews.openArticles(root)) {
      const target = await workspace.articleTarget(root, articlePath);
      if (!target) continue;
      try {
        const build = await workspace.build(target);
        if (!hasErrors(build.artifact.diagnostics)) previews.updateOpen(root, articlePath, build);
      } catch (error) {
        workspace.reportError(error, false);
      }
    }
  }

  async function handleSavedDocument(document: vscode.TextDocument): Promise<void> {
    if (!vscode.workspace.isTrusted) return;
    if (document.uri.scheme !== "file") return;
    const root = workspace.rootForUri(document.uri);
    if (!root) return;
    workspace.notifyChanged();
    if (vscode.workspace.getConfiguration("fafa").get<boolean>("autoCheckOnSave", true)) {
      const target = await workspace.resolveArticle(document.uri, false);
      if (target) {
        try {
          const build = await workspace.build(target);
          if (!hasErrors(build.artifact.diagnostics)) previews.updateOpen(root, target.articlePath, build);
        } catch (error) {
          workspace.reportError(error, false);
        }
      }
    }
    if (vscode.workspace.getConfiguration("fafa").get<boolean>("autoRefreshPreview", true)) {
      await refreshOpenPreviews(root);
    }
  }

  await workspace.initialize();
  refreshViews();
  await workspace.followEditor(vscode.window.activeTextEditor?.document.uri);
  output.info("FaFa VS Code 扩展已激活");
}

export function deactivate(): void {}
