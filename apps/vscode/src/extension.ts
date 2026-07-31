import { basename } from "node:path";
import { hasErrors, FaFaError } from "@fafa/domain";
import type { ArticleExportResult } from "@fafa/exporter";
import * as vscode from "vscode";
import {
  createExportCoordinator,
  defaultExportUri,
  exportAppearanceQuickPickItems,
  exportDestinationLabel,
  exportQuickPickItems,
  type ExportQuickPickItem,
  type ExportRecoveryResult,
} from "./export.js";
import { createVscodeTranslator } from "./i18n.js";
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

const t = createVscodeTranslator(vscode.env.language);

type ProjectCommandArgument = ProjectTarget | ArticleTarget | vscode.Uri | undefined;
type ArticleCommandArgument = ArticleTarget | vscode.Uri | undefined;

function register<Arguments extends unknown[]>(
  context: vscode.ExtensionContext,
  workspace: FaFaWorkspace,
  command: string,
  action: (...arguments_: Arguments) => Promise<unknown> | unknown,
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
  const choice = await vscode.window.showWarningMessage(t("trust.message"), t("trust.manage"));
  if (choice) await vscode.commands.executeCommand("workbench.trust.manage");
  return false;
}

function exportFilters(selected: ExportQuickPickItem): Record<string, string[]> {
  return { [selected.label]: [selected.format] };
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  process.env.FAFA_INTERNAL_THEMES_DIR = context.asAbsolutePath("themes");

  const output = vscode.window.createOutputChannel("FaFa", { log: true });
  const diagnostics = vscode.languages.createDiagnosticCollection("fafa");
  const workspace = new FaFaWorkspace(context, output, diagnostics);
  const exportArticle = createExportCoordinator<ArticleTarget, vscode.Uri, ArticleExportResult>({
    cancelledMessage: t("export.cancelled"),
    selectFormat: () =>
      vscode.window.showQuickPick(exportQuickPickItems(t), {
        placeHolder: t("export.pickFormat"),
      }),
    selectAppearance: async (_target, _selected, suggested) => {
      if (suggested) return suggested;
      return (
        await vscode.window.showQuickPick(exportAppearanceQuickPickItems(t), {
          placeHolder: t("export.pickAppearance"),
        })
      )?.appearance;
    },
    selectDestination: (target, selected, appearance) =>
      vscode.window.showSaveDialog({
        title: t("export.saveTitle", { format: selected.format.toUpperCase() }),
        defaultUri: vscode.Uri.parse(defaultExportUri(target, selected.format, appearance).href),
        filters: exportFilters(selected),
      }),
    exportArticle: (target, selected, appearance) =>
      withProgress(
        t("export.progress", {
          article: target.name,
          format: selected.format.toUpperCase(),
        }),
        () => workspace.exportArticle(target, { format: selected.format, appearance }),
      ),
    write: (destination, bytes) => vscode.workspace.fs.writeFile(destination, bytes),
    successMessage: (target, destination) =>
      t("export.saved", {
        article: target.name,
        path: exportDestinationLabel(destination),
      }),
    recordSuccess: (target, destination, exported, message) => {
      output.appendLine(
        JSON.stringify(
          {
            command: "export",
            article: exported.articleId,
            format: exported.format,
            appearance: exported.appearance,
            output: destination.toString(),
            buildHash: exported.buildHash,
            browserSource: exported.browserSource,
          },
          null,
          2,
        ),
      );
      void vscode.window.showInformationMessage(message);
    },
    isMissingBrowser: (error) => error instanceof FaFaError && error.code === "BROWSER_NOT_FOUND",
    recoverMissingBrowser: () => recoverMissingBrowser(),
  });
  const previews = new PreviewManager({
    changeTheme: async (target, reference) => {
      if (!(await requireTrustedWorkspace())) {
        throw new FaFaError("CONFIG_INVALID", t("trust.theme"));
      }
      return workspace.setArticleTheme(target, reference);
    },
    chooseTheme: async (target) => {
      if (!(await requireTrustedWorkspace())) return undefined;
      return workspace.selectArticleTheme(target);
    },
    changeCodeTheme: async (target, reference) => {
      if (!(await requireTrustedWorkspace())) {
        throw new FaFaError("CONFIG_INVALID", t("trust.codeTheme"));
      }
      return workspace.setArticleCodeTheme(target, reference);
    },
    chooseCodeTheme: async (target) => {
      if (!(await requireTrustedWorkspace())) return undefined;
      return workspace.selectArticleCodeTheme(target);
    },
    changeImageCaption: async (target, reference) => {
      if (!(await requireTrustedWorkspace())) {
        throw new FaFaError("CONFIG_INVALID", t("trust.caption"));
      }
      return workspace.setArticleImageCaption(target, reference);
    },
    exportArticle,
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
  status.name = t("status.workspaceName");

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
      ? t("status.workspaceTooltip", {
          root,
          account: workspace.selectedAccountId() ?? t("status.noAccount"),
        })
      : t("status.initialize");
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
    if (!(await requireTrustedWorkspace())) return t("draft.untrusted");
    const accountId = await workspace.deliveryAccount(target.root);
    if (!accountId) return t("draft.noAccount");
    const plan = await withProgress(t("draft.planning"), () => workspace.planDraft(target, accountId));
    if (hasErrors(plan.diagnostics)) {
      throw new FaFaError("CHECK_FAILED", t("draft.planFailed"), {
        diagnostics: plan.diagnostics,
      });
    }
    output.appendLine(JSON.stringify({ command: "draft.push.dry-run", ...plan }, null, 2));
    const summary = t("draft.planPassed", {
      account: plan.accountId,
      summary: draftPlanSummary(plan, t),
      hash: shortHash(plan.buildHash),
    });
    void vscode.window.showInformationMessage(summary, t("action.viewOutput")).then((choice) => {
      if (choice) output.show(true);
    });
    return summary;
  }

  async function pushDraftTarget(target: ArticleTarget): Promise<string> {
    if (!(await requireTrustedWorkspace())) return t("draft.untrusted");
    const accountId = await workspace.deliveryAccount(target.root);
    if (!accountId) return t("draft.noAccount");
    const plan = await withProgress(t("draft.planning"), () => workspace.planDraft(target, accountId));
    if (hasErrors(plan.diagnostics)) {
      throw new FaFaError("CHECK_FAILED", t("draft.planFailed"), {
        diagnostics: plan.diagnostics,
      });
    }
    output.appendLine(JSON.stringify({ command: "draft.push.dry-run", ...plan }, null, 2));
    const confirmation = await vscode.window.showWarningMessage(
      t("draft.confirmMessage", {
        account: plan.accountId,
        summary: draftPlanSummary(plan, t),
      }),
      {
        modal: true,
        detail: t("draft.confirmDetail", { article: target.name, hash: plan.buildHash }),
      },
      t("draft.confirm"),
    );
    if (confirmation !== t("draft.confirm")) return t("draft.cancelled");

    const currentPlan = await withProgress(t("draft.checkingFreshness"), () =>
      workspace.planDraft(target, accountId),
    );
    if (currentPlan.buildHash !== plan.buildHash) {
      throw new FaFaError("STALE_BUILD", t("draft.stale"));
    }
    const receipt = await withProgress(t("draft.pushing"), () => workspace.pushDraft(target, accountId));
    output.appendLine(JSON.stringify({ command: "draft.push", ...receipt }, null, 2));
    workspace.notifyChanged();
    const summary = t("draft.receipt", {
      action: receipt.action === "created" ? t("draft.created") : t("draft.updated"),
      mediaId: receipt.mediaId,
    });
    void vscode.window.showInformationMessage(summary, t("action.viewReceipt")).then((choice) => {
      if (choice) output.show(true);
    });
    return summary;
  }

  async function installExportBrowserRuntime(): Promise<void> {
    await withProgress(t("export.installingBrowser"), () => workspace.installExportBrowser());
  }

  async function recoverMissingBrowser(): Promise<ExportRecoveryResult> {
    const choice = await vscode.window.showErrorMessage(
      t("export.missingBrowser"),
      t("export.installBrowser"),
      t("export.configureBrowser"),
    );
    if (choice === t("export.installBrowser")) {
      await installExportBrowserRuntime();
      const message = t("export.retryAfterBrowserRecovery");
      void vscode.window.showInformationMessage(message);
      return { status: "needsRetry", message };
    }
    if (choice === t("export.configureBrowser")) {
      await vscode.commands.executeCommand("workbench.action.openSettings", "fafa.browserPath");
      const message = t("export.retryAfterBrowserRecovery");
      void vscode.window.showInformationMessage(message);
      return { status: "needsRetry", message };
    }
    return { status: "cancelled", message: t("export.cancelled") };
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
  register(context, workspace, "fafa.selectArticleImageCaption", async (argument: ArticleCommandArgument) => {
    if (!(await requireTrustedWorkspace())) return;
    const target = await resolveArticleTarget(argument);
    if (!target) return;
    const build = await workspace.selectArticleImageCaption(target);
    if (build) previews.updateOpen(target.root, target.articlePath, build);
  });
  register(context, workspace, "fafa.selectImageCaption", async (argument: ProjectCommandArgument) => {
    if (!(await requireTrustedWorkspace())) return;
    await workspace.selectImageCaption(argument);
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
    withProgress(t("account.probing"), () => workspace.probeAccount(argument)),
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
    const build = await withProgress(t("check.progress", { article: target.name }), () =>
      workspace.build(target),
    );
    previews.updateOpen(target.root, target.articlePath, build);
    if (hasErrors(build.artifact.diagnostics)) {
      void vscode.window
        .showWarningMessage(t("check.failedProblems"), t("check.openProblems"))
        .then((choice) => {
          if (choice) void vscode.commands.executeCommand("workbench.actions.view.problems");
        });
      return;
    }
    void vscode.window.setStatusBarMessage(
      t("check.passed", {
        article: target.name,
        hash: shortHash(build.artifact.buildHash),
      }),
      5000,
    );
  });

  register(context, workspace, "fafa.previewArticle", async (argument: ArticleCommandArgument) => {
    if (!(await requireTrustedWorkspace())) return;
    const target = await resolveArticleTarget(argument);
    if (!target) return;
    const build = await withProgress(t("preview.generating", { article: target.name }), () =>
      workspace.build(target),
    );
    if (hasErrors(build.artifact.diagnostics)) {
      throw new FaFaError("CHECK_FAILED", t("preview.validationFailed"), {
        diagnostics: build.artifact.diagnostics,
      });
    }
    previews.open(target, build);
  });

  register(context, workspace, "fafa.exportArticle", async (argument: ArticleCommandArgument) => {
    if (!(await requireTrustedWorkspace())) {
      return { status: "cancelled", message: t("export.cancelled") };
    }
    const target = await resolveArticleTarget(argument);
    if (!target) return { status: "cancelled", message: t("export.cancelled") };
    return exportArticle(target);
  });

  register(context, workspace, "fafa.installExportBrowser", async () => {
    if (!(await requireTrustedWorkspace())) return;
    await installExportBrowserRuntime();
    void vscode.window.showInformationMessage(t("export.browserInstalled"));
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
  output.info(t("extension.activated"));
}

export function deactivate(): void {}
