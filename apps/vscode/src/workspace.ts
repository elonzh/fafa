import { basename, join, relative, resolve } from "node:path";
import type { ArticleExportOptions, BuildResult, DraftPushPlan, OperationRecord } from "@fafa/application";
import { FaFaService, installExportBrowser } from "@fafa/application";
import {
  type AccountConfig,
  createProject,
  getFaFaHome,
  loadUserConfig,
  removeAccount,
  resolveInsideProject,
  setProjectDefaultCodeTheme,
  setProjectDefaultImageCaption,
  setProjectDefaultTheme,
  toPublicUserConfig,
  type PublicUserConfig,
  upsertAccount,
} from "@fafa/config";
import { type Diagnostic as FaFaDiagnostic, type DraftReceipt, FaFaError } from "@fafa/domain";
import type { ArticleExportResult, BrowserRuntimeStatus } from "@fafa/exporter";
import {
  listCodeHighlightThemes,
  listImageCaptionModes,
  listWechatThemePresets,
  resolveCodeHighlightTheme,
  resolveImageCaptionMode,
  resolveWechatTheme,
} from "@fafa/renderer-wechat";
import { createDefaultWechatClient } from "@fafa/wechat-adapter";
import * as vscode from "vscode";
import { createVscodeTranslator, resolveVscodeLocale } from "./i18n.js";
import {
  type AccountTarget,
  type ArticleTarget,
  deepestProjectRoot,
  isPathInside,
  type ProjectSnapshot,
  type ProjectTarget,
  setFrontmatterCodeTheme,
  setFrontmatterImageCaption,
  setFrontmatterTheme,
} from "./model.js";
const SELECTED_ACCOUNTS_KEY = "fafa.selectedAccounts";
const ACTIVE_PROJECT_KEY = "fafa.activeProjectRoot";
const locale = resolveVscodeLocale(vscode.env.language);
const t = createVscodeTranslator(vscode.env.language);

type ArticleArgument = ArticleTarget | vscode.Uri | undefined;
type ProjectArgument = ProjectTarget | ArticleTarget | vscode.Uri | undefined;

function diagnosticSeverity(severity: FaFaDiagnostic["severity"]): vscode.DiagnosticSeverity {
  if (severity === "error") return vscode.DiagnosticSeverity.Error;
  if (severity === "warning") return vscode.DiagnosticSeverity.Warning;
  return vscode.DiagnosticSeverity.Information;
}

function isFaFaDiagnostic(value: unknown): value is FaFaDiagnostic {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<FaFaDiagnostic>;
  return (
    typeof candidate.code === "string" &&
    typeof candidate.message === "string" &&
    (candidate.severity === "error" || candidate.severity === "warning" || candidate.severity === "info")
  );
}

function diagnosticsFromError(error: unknown): FaFaDiagnostic[] {
  if (!(error instanceof FaFaError)) return [];
  const diagnostics = error.details?.diagnostics;
  return Array.isArray(diagnostics) ? diagnostics.filter(isFaFaDiagnostic) : [];
}

function errorText(error: unknown): string {
  if (error instanceof FaFaError) return `${error.code}: ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}

function isUri(value: ProjectArgument): value is vscode.Uri {
  return Boolean(value && typeof value === "object" && "scheme" in value && "fsPath" in value);
}

function workspaceFolderName(root: string): string {
  const folder = vscode.workspace.workspaceFolders?.find(
    (candidate) => resolve(candidate.uri.fsPath) === resolve(root),
  );
  return folder?.name ?? (basename(root) || root);
}

export class FaFaWorkspace implements vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.emitter.event;
  private roots: string[] = [];
  private activeRoot: string | undefined;
  private readonly selectedAccounts: Record<string, string>;
  private readonly articleDiagnostics = new Map<string, Map<string, vscode.Diagnostic[]>>();

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly output: vscode.OutputChannel,
    private readonly diagnostics: vscode.DiagnosticCollection,
  ) {
    this.selectedAccounts = context.workspaceState.get<Record<string, string>>(SELECTED_ACCOUNTS_KEY, {});
  }

  get activeProjectRoot(): string | undefined {
    return this.activeRoot;
  }

  get home(): string {
    const configured = vscode.workspace.getConfiguration("fafa").get<string>("home", "").trim();
    return configured ? resolve(configured) : getFaFaHome();
  }

  async initialize(): Promise<void> {
    await this.refreshProjects();
  }

  async refreshProjects(): Promise<void> {
    const configuredRoots = await Promise.all(
      (vscode.workspace.workspaceFolders ?? []).map(async (folder) => {
        if (folder.uri.scheme !== "file") return undefined;
        try {
          const stat = await vscode.workspace.fs.stat(vscode.Uri.joinPath(folder.uri, "fafa.config.yaml"));
          return stat.type === vscode.FileType.File ? resolve(folder.uri.fsPath) : undefined;
        } catch {
          return undefined;
        }
      }),
    );
    const previousRoots = new Set(this.roots);
    this.roots = configuredRoots.filter((root): root is string => Boolean(root));

    for (const removed of [...previousRoots].filter((root) => !this.roots.includes(root))) {
      this.clearProjectDiagnostics(removed);
    }

    const restored = this.context.workspaceState.get<string>(ACTIVE_PROJECT_KEY);
    const editorRoot = vscode.window.activeTextEditor
      ? deepestProjectRoot(this.roots, vscode.window.activeTextEditor.document.uri.fsPath)
      : undefined;
    const next =
      editorRoot ??
      (this.activeRoot && this.roots.includes(this.activeRoot) ? this.activeRoot : undefined) ??
      (restored && this.roots.includes(restored) ? restored : undefined) ??
      this.roots[0];
    await this.setActiveProject(next);
    await vscode.commands.executeCommand("setContext", "fafa.hasProjects", this.roots.length > 0);
    this.emitter.fire();
  }

  notifyChanged(): void {
    this.emitter.fire();
  }

  rootForUri(uri: vscode.Uri): string | undefined {
    return deepestProjectRoot(this.roots, uri.fsPath);
  }

  async followEditor(uri: vscode.Uri | undefined): Promise<void> {
    if (!uri || uri.scheme !== "file") return;
    const root = this.rootForUri(uri);
    if (root && root !== this.activeRoot) await this.setActiveProject(root);
  }

  async setActiveProject(root: string | undefined): Promise<void> {
    if (root && !this.roots.includes(root)) return;
    this.activeRoot = root;
    await this.context.workspaceState.update(ACTIVE_PROJECT_KEY, root);
    await vscode.commands.executeCommand("setContext", "fafa.activeProject", root ?? "");
    this.emitter.fire();
  }

  async listProjects(): Promise<ProjectSnapshot[]> {
    const results = await Promise.allSettled(
      this.roots.map((root) =>
        this.withService(root, async (service) => ({
          root,
          name: workspaceFolderName(root),
          contentDirs: service.project.config.contentDirs,
          theme: service.project.config.defaults.theme,
          codeTheme: service.project.config.defaults.codeTheme,
          imageCaption: service.project.config.defaults.imageCaption,
          articles: await service.listArticles(),
        })),
      ),
    );
    return results.flatMap((result, index) => {
      if (result.status === "fulfilled") return [result.value];
      this.output.appendLine(
        t("workspace.readFailed", {
          root: this.roots[index] ?? "",
          message: errorText(result.reason),
        }),
      );
      return [];
    });
  }

  async listAccounts(): Promise<PublicUserConfig> {
    return toPublicUserConfig(await loadUserConfig(this.home));
  }

  selectedAccountId(): string | undefined {
    return this.activeRoot ? this.selectedAccounts[this.activeRoot] : undefined;
  }

  async listOperations(): Promise<{ root?: string; operations: OperationRecord[] }> {
    const root = this.activeRoot;
    if (!root) return { operations: [] };
    const configuredLimit = vscode.workspace.getConfiguration("fafa").get<number>("operationLimit", 50);
    const limit = Math.min(500, Math.max(1, configuredLimit));
    const operations = await this.withService(root, (service) => service.state.listOperations(limit));
    return { root, operations };
  }

  async chooseProject(argument?: ProjectArgument, forcePick = false): Promise<string | undefined> {
    const candidate =
      argument && !isUri(argument) && (argument.kind === "project" || argument.kind === "article")
        ? argument.root
        : isUri(argument)
          ? this.rootForUri(argument)
          : undefined;
    if (candidate) {
      await this.setActiveProject(candidate);
      return candidate;
    }
    if (this.activeRoot && !forcePick) return this.activeRoot;
    if (this.roots.length === 1) return this.roots[0];
    if (!this.roots.length) {
      void vscode.window.showWarningMessage(t("workspace.notInitialized"));
      return undefined;
    }
    const selected = await vscode.window.showQuickPick(
      this.roots.map((root) => ({ label: workspaceFolderName(root), description: root, root })),
      { placeHolder: t("workspace.pickFolder") },
    );
    if (selected) await this.setActiveProject(selected.root);
    return selected?.root;
  }

  async selectProject(argument?: ProjectArgument): Promise<void> {
    const root = await this.chooseProject(argument, !argument);
    if (root) void vscode.window.showInformationMessage(t("workspace.current", { root }));
  }

  async resolveArticle(argument?: ArticleArgument, allowPick = true): Promise<ArticleTarget | undefined> {
    if (argument && !isUri(argument) && argument.kind === "article") {
      await this.setActiveProject(argument.root);
      return argument;
    }

    const uri = isUri(argument) ? argument : vscode.window.activeTextEditor?.document.uri;
    if (uri?.scheme === "file") {
      const root = this.rootForUri(uri);
      if (root) {
        const articles = await this.withService(root, (service) => service.listArticles());
        const article = articles.find((candidate) => resolve(root, candidate.path) === resolve(uri.fsPath));
        if (article) {
          await this.setActiveProject(root);
          return {
            kind: "article",
            root,
            articlePath: article.path,
            articleId: article.id,
            name: article.name,
          };
        }
      }
      if (isUri(argument)) {
        void vscode.window.showWarningMessage(t("article.invalidSelection"));
        return undefined;
      }
    }

    if (!allowPick) return undefined;

    const projects = await this.listProjects();
    const choices = projects.flatMap((project) =>
      project.articles.map((article) => ({
        label: article.name,
        description: project.name,
        detail: join(project.root, article.path),
        target: {
          kind: "article" as const,
          root: project.root,
          articlePath: article.path,
          articleId: article.id,
          name: article.name,
        },
      })),
    );
    if (!choices.length) {
      void vscode.window.showWarningMessage(t("article.none"));
      return undefined;
    }
    const selected = await vscode.window.showQuickPick(choices, { placeHolder: t("article.pick") });
    if (selected) await this.setActiveProject(selected.target.root);
    return selected?.target;
  }

  async articleTarget(root: string, articlePath: string): Promise<ArticleTarget | undefined> {
    const articles = await this.withService(root, (service) => service.listArticles());
    const article = articles.find((candidate) => candidate.path === articlePath);
    return article
      ? {
          kind: "article",
          root,
          articlePath: article.path,
          articleId: article.id,
          name: article.name,
        }
      : undefined;
  }

  async openArticle(argument?: ArticleArgument): Promise<void> {
    const target = await this.resolveArticle(argument);
    if (!target) return;
    const document = await vscode.workspace.openTextDocument(
      vscode.Uri.file(join(target.root, target.articlePath)),
    );
    await vscode.window.showTextDocument(document);
  }

  async revealArticleLine(target: ArticleTarget, line: number): Promise<void> {
    const uri = vscode.Uri.file(join(target.root, target.articlePath));
    const document = await vscode.workspace.openTextDocument(uri);
    const editor =
      vscode.window.visibleTextEditors.find((candidate) => candidate.document.uri.fsPath === uri.fsPath) ??
      (await vscode.window.showTextDocument(document, {
        viewColumn: vscode.ViewColumn.One,
        preserveFocus: true,
        preview: false,
      }));
    const position = new vscode.Position(Math.max(0, Math.min(document.lineCount - 1, line - 1)), 0);
    editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.AtTop);
  }

  async openConfig(argument?: ProjectArgument): Promise<void> {
    const root = await this.chooseProject(argument);
    if (!root) return;
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(join(root, "fafa.config.yaml")));
    await vscode.window.showTextDocument(document);
  }

  async build(target: ArticleTarget): Promise<BuildResult> {
    try {
      const build = await this.withService(target.root, (service) => service.build(target.articlePath));
      this.setArticleDiagnostics(target, build.artifact.diagnostics);
      return build;
    } catch (error) {
      const diagnostics = diagnosticsFromError(error);
      if (diagnostics.length) this.setArticleDiagnostics(target, diagnostics);
      throw error;
    }
  }

  async exportArticle(
    target: ArticleTarget,
    options: Pick<ArticleExportOptions, "format" | "appearance" | "width">,
  ): Promise<ArticleExportResult> {
    const browserPath = vscode.workspace.getConfiguration("fafa").get<string>("browserPath", "").trim();
    try {
      return await this.withService(target.root, (service) =>
        service.exportArticle(target.articlePath, {
          ...options,
          ...(browserPath ? { browserPath } : {}),
        }),
      );
    } catch (error) {
      const diagnostics = diagnosticsFromError(error);
      if (diagnostics.length) this.setArticleDiagnostics(target, diagnostics);
      throw error;
    }
  }

  installExportBrowser(): Promise<BrowserRuntimeStatus> {
    return installExportBrowser(this.home);
  }

  async planDraft(target: ArticleTarget, accountId: string): Promise<DraftPushPlan> {
    const plan = await this.withService(target.root, (service) =>
      service.planDraftPush(target.articlePath, accountId),
    );
    this.setArticleDiagnostics(target, plan.diagnostics);
    return plan;
  }

  async pushDraft(target: ArticleTarget, accountId: string): Promise<DraftReceipt> {
    return this.withService(target.root, (service) => service.pushDraft(target.articlePath, accountId));
  }

  async deliveryAccount(root: string): Promise<string | undefined> {
    const config = await this.listAccounts();
    if (!config.accounts.length) {
      void vscode.window.showWarningMessage(t("account.configureFirst"), t("account.add")).then((choice) => {
        if (choice) void vscode.commands.executeCommand("fafa.addAccount");
      });
      return undefined;
    }
    const stored = this.selectedAccounts[root];
    const candidate = config.accounts.find((account) => account.id === stored)?.id ?? config.defaultAccount;
    if (candidate && config.accounts.some((account) => account.id === candidate)) {
      await this.setSelectedAccount(root, candidate);
      return candidate;
    }
    if (config.accounts.length === 1) {
      const accountId = config.accounts[0]?.id;
      if (accountId) await this.setSelectedAccount(root, accountId);
      return accountId;
    }
    const selected = await vscode.window.showQuickPick(
      config.accounts.map((account) => ({
        label: account.name,
        description: account.id,
        detail: account.appId,
        accountId: account.id,
      })),
      { placeHolder: t("account.pickDelivery") },
    );
    if (selected) await this.setSelectedAccount(root, selected.accountId);
    return selected?.accountId;
  }

  async selectAccount(argument?: AccountTarget): Promise<void> {
    const root = await this.chooseProject();
    if (!root) return;
    let accountId = argument?.account.id;
    if (!accountId) {
      const config = await this.listAccounts();
      const selected = await vscode.window.showQuickPick(
        config.accounts.map((account) => ({
          label: account.name,
          description: account.id,
          accountId: account.id,
        })),
        { placeHolder: t("account.pickDelivery") },
      );
      accountId = selected?.accountId;
    }
    if (!accountId) return;
    await this.setSelectedAccount(root, accountId);
    void vscode.window.showInformationMessage(t("account.currentInfo", { account: accountId }));
  }

  async saveAccount(existing?: AccountTarget): Promise<void> {
    const current = existing?.account;
    const id =
      current?.id ??
      (await vscode.window.showInputBox({
        title: t("account.addTitle"),
        prompt: t("account.idPrompt"),
        validateInput: (value) => (/^[a-z0-9][a-z0-9-]*$/.test(value) ? undefined : t("account.idInvalid")),
        ignoreFocusOut: true,
      }));
    if (!id) return;
    const name = await vscode.window.showInputBox({
      title: current ? t("account.editTitle", { id }) : t("account.addTitle"),
      prompt: t("account.namePrompt"),
      value: current?.name ?? "",
      validateInput: (value) => (value.trim() ? undefined : t("account.nameEmpty")),
      ignoreFocusOut: true,
    });
    if (!name) return;
    const appId = await vscode.window.showInputBox({
      title: current ? t("account.editTitle", { id }) : t("account.addTitle"),
      prompt: t("account.appIdPrompt"),
      value: current?.appId ?? "",
      validateInput: (value) => (value.trim() ? undefined : t("account.appIdEmpty")),
      ignoreFocusOut: true,
    });
    if (!appId) return;
    const appSecret = await vscode.window.showInputBox({
      title: current ? t("account.editTitle", { id }) : t("account.addTitle"),
      prompt: current ? t("account.secretExisting") : t("account.secretPrompt"),
      password: true,
      validateInput: (value) => (!current && !value ? t("account.secretRequired") : undefined),
      ignoreFocusOut: true,
    });
    if (appSecret === undefined || (!current && !appSecret)) return;
    const accountTypes = [
      { label: t("account.production"), value: false },
      { label: t("account.testAccount"), value: true },
    ];
    if (current?.test) accountTypes.reverse();
    const accountType = await vscode.window.showQuickPick(accountTypes, {
      title: current ? t("account.editTitle", { id }) : t("account.addTitle"),
      placeHolder: t("account.typePrompt"),
      ignoreFocusOut: true,
    });
    if (!accountType) return;

    await upsertAccount(
      {
        id,
        name: name.trim(),
        appId: appId.trim(),
        platform: "wechat",
        test: accountType.value,
        ...(appSecret ? { appSecret } : {}),
      },
      this.home,
    );
    if (this.activeRoot && !this.selectedAccounts[this.activeRoot]) {
      await this.setSelectedAccount(this.activeRoot, id);
    }
    this.output.appendLine(t("account.savedLog", { id }));
    this.emitter.fire();
    void vscode.window.showInformationMessage(t("account.saved", { id }));
  }

  async removeAccount(argument?: AccountTarget): Promise<void> {
    const account = await this.resolveAccount(argument);
    if (!account) return;
    const confirmation = await vscode.window.showWarningMessage(
      t("account.removeConfirm", { name: account.name, id: account.id }),
      { modal: true },
      t("account.removeAction"),
    );
    if (confirmation !== t("account.removeAction")) return;
    await removeAccount(account.id, this.home);
    for (const [root, selected] of Object.entries(this.selectedAccounts)) {
      if (selected === account.id) delete this.selectedAccounts[root];
    }
    await this.persistSelectedAccounts();
    this.emitter.fire();
    void vscode.window.showInformationMessage(t("account.removed", { id: account.id }));
  }

  async probeAccount(argument?: AccountTarget): Promise<void> {
    const account = await this.resolveAccount(argument);
    if (!account) return;
    const result = await createDefaultWechatClient(this.home).probeDraftCapability({
      appId: account.appId,
      appSecret: await this.accountSecret(account.id),
    });
    this.output.appendLine(t("account.probeLog", { id: account.id, result: JSON.stringify(result) }));
    void vscode.window.showInformationMessage(
      t("account.probeSuccess", { name: account.name, checkedAt: result.checkedAt }),
    );
  }

  async selectTheme(argument?: ProjectArgument): Promise<void> {
    const root = await this.chooseProject(argument);
    if (!root) return;
    const reference = await this.chooseThemeReference(root, t("theme.workspaceTitle"));
    if (!reference) return;
    const theme = await resolveWechatTheme(root, reference, locale);
    await setProjectDefaultTheme(root, theme.reference);
    this.emitter.fire();
    void vscode.window.showInformationMessage(t("theme.workspaceSet", { name: theme.name }));
  }

  async selectArticleTheme(argument?: ArticleArgument): Promise<BuildResult | undefined> {
    const target = await this.resolveArticle(argument);
    if (!target) return undefined;
    const reference = await this.chooseThemeReference(
      target.root,
      t("theme.articleTitle", { article: target.name }),
    );
    if (!reference) return undefined;
    return this.setArticleTheme(target, reference);
  }

  async setArticleTheme(target: ArticleTarget, reference: string): Promise<BuildResult> {
    const theme = await resolveWechatTheme(target.root, reference, locale);
    const uri = vscode.Uri.file(join(target.root, target.articlePath));
    const document = await vscode.workspace.openTextDocument(uri);
    const current = document.getText();
    const updated = setFrontmatterTheme(current, theme.reference, t);
    if (updated !== current) {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(
        uri,
        new vscode.Range(document.positionAt(0), document.positionAt(current.length)),
        updated,
      );
      if (!(await vscode.workspace.applyEdit(edit))) {
        throw new FaFaError("CONFIG_INVALID", t("theme.updateFailed", { path: target.articlePath }));
      }
      if (!(await document.save())) {
        throw new FaFaError("CONFIG_INVALID", t("theme.saveFailed", { path: target.articlePath }));
      }
    }
    const build = await this.build(target);
    this.emitter.fire();
    void vscode.window.setStatusBarMessage(t("theme.articleSet", { name: theme.name }), 4000);
    return build;
  }

  async selectCodeTheme(argument?: ProjectArgument): Promise<void> {
    const root = await this.chooseProject(argument);
    if (!root) return;
    const selected = await this.chooseCodeTheme(t("codeTheme.workspaceTitle"));
    if (!selected) return;
    await setProjectDefaultCodeTheme(root, selected.id);
    this.emitter.fire();
    void vscode.window.showInformationMessage(t("codeTheme.workspaceSet", { name: selected.name }));
  }

  async selectArticleCodeTheme(argument?: ArticleArgument): Promise<BuildResult | undefined> {
    const target = await this.resolveArticle(argument);
    if (!target) return undefined;
    const selected = await this.chooseCodeTheme(t("codeTheme.articleTitle", { article: target.name }));
    if (!selected) return undefined;
    return this.setArticleCodeTheme(target, selected.id);
  }

  async setArticleCodeTheme(target: ArticleTarget, reference: string): Promise<BuildResult> {
    const codeTheme = resolveCodeHighlightTheme(reference, locale);
    const uri = vscode.Uri.file(join(target.root, target.articlePath));
    const document = await vscode.workspace.openTextDocument(uri);
    const current = document.getText();
    const updated = setFrontmatterCodeTheme(current, codeTheme.id, t);
    if (updated !== current) {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(
        uri,
        new vscode.Range(document.positionAt(0), document.positionAt(current.length)),
        updated,
      );
      if (!(await vscode.workspace.applyEdit(edit))) {
        throw new FaFaError("CONFIG_INVALID", t("codeTheme.updateFailed", { path: target.articlePath }));
      }
      if (!(await document.save())) {
        throw new FaFaError("CONFIG_INVALID", t("codeTheme.saveFailed", { path: target.articlePath }));
      }
    }
    const build = await this.build(target);
    this.emitter.fire();
    void vscode.window.setStatusBarMessage(t("codeTheme.articleSet", { name: codeTheme.name }), 4000);
    return build;
  }

  async selectImageCaption(argument?: ProjectArgument): Promise<void> {
    const root = await this.chooseProject(argument);
    if (!root) return;
    const selected = await this.chooseImageCaption(t("caption.workspaceTitle"));
    if (!selected) return;
    await setProjectDefaultImageCaption(root, selected.id);
    this.emitter.fire();
    void vscode.window.showInformationMessage(t("caption.workspaceSet", { name: selected.name }));
  }

  async selectArticleImageCaption(argument?: ArticleArgument): Promise<BuildResult | undefined> {
    const target = await this.resolveArticle(argument);
    if (!target) return undefined;
    const selected = await this.chooseImageCaption(t("caption.articleTitle", { article: target.name }));
    if (!selected) return undefined;
    return this.setArticleImageCaption(target, selected.id);
  }

  async setArticleImageCaption(target: ArticleTarget, reference: string): Promise<BuildResult> {
    const imageCaption = resolveImageCaptionMode(reference);
    const summary = listImageCaptionModes(locale).find(({ id }) => id === imageCaption);
    const uri = vscode.Uri.file(join(target.root, target.articlePath));
    const document = await vscode.workspace.openTextDocument(uri);
    const current = document.getText();
    const updated = setFrontmatterImageCaption(current, imageCaption, t);
    if (updated !== current) {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(
        uri,
        new vscode.Range(document.positionAt(0), document.positionAt(current.length)),
        updated,
      );
      if (!(await vscode.workspace.applyEdit(edit))) {
        throw new FaFaError("CONFIG_INVALID", t("caption.updateFailed", { path: target.articlePath }));
      }
      if (!(await document.save())) {
        throw new FaFaError("CONFIG_INVALID", t("caption.saveFailed", { path: target.articlePath }));
      }
    }
    const build = await this.build(target);
    this.emitter.fire();
    void vscode.window.setStatusBarMessage(
      t("caption.articleSet", { name: summary?.name ?? imageCaption }),
      4000,
    );
    return build;
  }

  async initializeLibrary(): Promise<void> {
    const folders = (vscode.workspace.workspaceFolders ?? []).filter(
      (folder) => folder.uri.scheme === "file",
    );
    if (!folders.length) {
      void vscode.window.showWarningMessage(t("initialize.noFolder"));
      return;
    }

    const folder =
      folders.length === 1
        ? folders[0]
        : await vscode.window
            .showQuickPick(
              folders.map((candidate) => ({
                label: candidate.name,
                description: candidate.uri.fsPath,
                folder: candidate,
              })),
              { placeHolder: t("initialize.pickFolder") },
            )
            .then((selected) => selected?.folder);
    if (!folder) return;

    const configUri = vscode.Uri.joinPath(folder.uri, "fafa.config.yaml");
    try {
      const stat = await vscode.workspace.fs.stat(configUri);
      if (stat.type === vscode.FileType.File) {
        await this.refreshProjects();
        await this.setActiveProject(resolve(folder.uri.fsPath));
        void vscode.window.showInformationMessage(t("initialize.created", { root: folder.uri.fsPath }));
        return;
      }
    } catch {
      // The selected workspace folder has not been initialized yet.
    }

    const project = await createProject(folder.uri.fsPath);
    await this.refreshProjects();
    await this.setActiveProject(project.root);
    void vscode.window.showInformationMessage(t("initialize.created", { root: project.root }));
  }

  showOperation(root: string, operation: OperationRecord): void {
    this.output.appendLine(
      JSON.stringify(
        {
          project: root,
          ...operation,
        },
        null,
        2,
      ),
    );
    this.output.show(true);
  }

  reportError(error: unknown, showMessage = true): void {
    const message = errorText(error);
    this.output.appendLine(message);
    if (error instanceof Error && error.stack) this.output.appendLine(error.stack);
    if (showMessage)
      void vscode.window.showErrorMessage(message, t("error.viewOutput")).then((choice) => {
        if (choice) this.output.show(true);
      });
  }

  dispose(): void {
    this.emitter.dispose();
  }

  private async chooseThemeReference(root: string, placeHolder: string): Promise<string | undefined> {
    const selected = await vscode.window.showQuickPick(
      [
        ...listWechatThemePresets(locale).map((preset) => ({
          label: preset.name,
          description: preset.id,
          detail: preset.description,
          reference: preset.id,
          custom: false,
        })),
        {
          label: t("theme.chooseCss"),
          description: t("theme.custom"),
          detail: t("theme.outside"),
          reference: "",
          custom: true,
        },
      ],
      { placeHolder },
    );
    if (!selected) return undefined;
    if (!selected.custom) return selected.reference;

    const picked = await vscode.window.showOpenDialog({
      title: t("theme.pickCss"),
      defaultUri: vscode.Uri.file(root),
      canSelectFiles: true,
      canSelectFolders: false,
      canSelectMany: false,
      filters: { CSS: ["css"] },
    });
    const themePath = picked?.[0]?.fsPath;
    if (!themePath) return undefined;
    resolveInsideProject(root, themePath);
    if (!isPathInside(root, themePath)) {
      throw new FaFaError("CONFIG_INVALID", t("theme.outside"));
    }
    return relative(root, themePath);
  }

  private async chooseCodeTheme(placeHolder: string) {
    return vscode.window.showQuickPick(
      listCodeHighlightThemes(locale).map((theme) => ({
        label: theme.name,
        description: theme.id,
        detail: theme.description,
        id: theme.id,
        name: theme.name,
      })),
      { placeHolder },
    );
  }

  private async chooseImageCaption(placeHolder: string) {
    return vscode.window.showQuickPick(
      listImageCaptionModes(locale).map((mode) => ({
        label: mode.name,
        description: mode.id,
        detail: mode.description,
        id: mode.id,
        name: mode.name,
      })),
      { placeHolder },
    );
  }

  private async withService<T>(root: string, action: (service: FaFaService) => Promise<T> | T): Promise<T> {
    const service = await FaFaService.open(root, { home: this.home });
    try {
      return await action(service);
    } finally {
      service.close();
    }
  }

  private async setSelectedAccount(root: string, accountId: string): Promise<void> {
    this.selectedAccounts[root] = accountId;
    await this.persistSelectedAccounts();
    this.emitter.fire();
  }

  private async persistSelectedAccounts(): Promise<void> {
    await this.context.workspaceState.update(SELECTED_ACCOUNTS_KEY, this.selectedAccounts);
  }

  private async resolveAccount(argument?: AccountTarget): Promise<AccountConfig | undefined> {
    if (argument?.kind === "account") return argument.account;
    const config = await this.listAccounts();
    const selected = await vscode.window.showQuickPick(
      config.accounts.map((account) => ({ label: account.name, description: account.id, account })),
      { placeHolder: t("account.pick") },
    );
    return selected?.account;
  }

  private async accountSecret(accountId: string): Promise<string> {
    const config = await loadUserConfig(this.home);
    const account = config.accounts.find((candidate) => candidate.id === accountId);
    if (!account) throw new FaFaError("CREDENTIAL_MISSING", `Account ${accountId} is not configured`);
    return account.appSecret;
  }

  private setArticleDiagnostics(target: ArticleTarget, diagnostics: FaFaDiagnostic[]): void {
    const key = `${target.root}\0${target.articlePath}`;
    const old = this.articleDiagnostics.get(key) ?? new Map<string, vscode.Diagnostic[]>();
    const next = new Map<string, vscode.Diagnostic[]>();
    const fallbackPath = join(target.root, target.articlePath);

    for (const diagnostic of diagnostics) {
      const file = diagnostic.location?.file ? resolve(target.root, diagnostic.location.file) : fallbackPath;
      const uri = vscode.Uri.file(file);
      const line = Math.max(0, (diagnostic.location?.line ?? 1) - 1);
      const column = Math.max(0, (diagnostic.location?.column ?? 1) - 1);
      const item = new vscode.Diagnostic(
        new vscode.Range(line, column, line, column + 1),
        diagnostic.hint ? `${diagnostic.message}\n${diagnostic.hint}` : diagnostic.message,
        diagnosticSeverity(diagnostic.severity),
      );
      item.code = diagnostic.code;
      item.source = "FaFa";
      const uriKey = uri.toString();
      next.set(uriKey, [...(next.get(uriKey) ?? []), item]);
    }

    this.articleDiagnostics.set(key, next);
    this.rebuildDiagnostics(new Set([...old.keys(), ...next.keys()]));
  }

  private clearProjectDiagnostics(root: string): void {
    const affected = new Set<string>();
    for (const [key, diagnostics] of this.articleDiagnostics) {
      if (!key.startsWith(`${root}\0`)) continue;
      for (const uri of diagnostics.keys()) affected.add(uri);
      this.articleDiagnostics.delete(key);
    }
    this.rebuildDiagnostics(affected);
  }

  private rebuildDiagnostics(uris: ReadonlySet<string>): void {
    for (const uri of uris) {
      const combined = [...this.articleDiagnostics.values()].flatMap((entry) => entry.get(uri) ?? []);
      if (combined.length) this.diagnostics.set(vscode.Uri.parse(uri), combined);
      else this.diagnostics.delete(vscode.Uri.parse(uri));
    }
  }
}
