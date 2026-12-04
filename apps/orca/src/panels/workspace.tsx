import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Card,
  Collapsible,
  EmptyState,
  env,
  Heading,
  IconButton,
  Input,
  List,
  ListItem,
  type PanelContext,
  plugin,
  RadioGroup,
  read,
  RelativeTime,
  Row,
  Select,
  Separator,
  set,
  Spinner,
  Stack,
  Switch,
  Tab,
  Tabs,
  Text,
} from "orca";
import { createOrcaTranslator, resolveOrcaLocale } from "../panel-i18n.ts";
import type {
  OrcaAccountSummary,
  OrcaCheckArticleResult,
  OrcaDraftPlanResult,
  OrcaExportAppearance,
  OrcaExportFormat,
  OrcaWorkspaceState,
} from "../protocol.ts";

interface NoticeState {
  tone: "success" | "warning" | "danger" | "neutral";
  title?: string;
  message: string;
}

interface AccountFormState {
  mode: "add" | "edit";
  id: string;
  name: string;
  appId: string;
  appSecret: string;
  test: boolean;
}

const workspaceState = atom<OrcaWorkspaceState | null>(null);
const loading = atom<boolean>(true);
const busy = atom<boolean>(false);
const activeTab = atom<string>("tab", "articles", { persist: "plugin" });
const searchQuery = atom<string>("");
const customThemePath = atom<string>("");
const exportFormat = atom<OrcaExportFormat>("exportFormat", "html", { persist: "plugin" });
const exportAppearance = atom<OrcaExportAppearance>("exportAppearance", "day", { persist: "plugin" });
const missingBrowserMessage = atom<string | null>(null);
const browserReadyForRetry = atom<boolean>(false);
const checkResult = atom<OrcaCheckArticleResult | null>(null);
const draftPlan = atom<OrcaDraftPlanResult | null>(null);
const notice = atom<NoticeState | null>(null);
const accountForm = atom<AccountFormState | null>(null);
const pendingRemoveAccountId = atom<string | null>(null);

function t(
  key: Parameters<ReturnType<typeof createOrcaTranslator>>[0],
  values?: Record<string, string | number>,
) {
  return createOrcaTranslator(env.locale)(key, values);
}

function currentLocale(): string {
  return resolveOrcaLocale(env.locale);
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function shortHash(hash: string): string {
  return hash.slice(0, 10);
}

async function runAction<T>(fn: () => Promise<T>): Promise<T | undefined> {
  set(busy, true);
  try {
    return await fn();
  } catch (error) {
    set(notice, { tone: "danger", message: formatError(error) });
    return undefined;
  } finally {
    set(busy, false);
  }
}

async function loadState(forceRefresh = false): Promise<void> {
  set(loading, true);
  try {
    const next = await plugin.request(forceRefresh ? "fafa.refresh" : "fafa.state", {
      locale: currentLocale(),
    });
    set(workspaceState, next);
  } catch (error) {
    set(notice, { tone: "danger", message: formatError(error) });
  } finally {
    set(loading, false);
  }
}

function clearArticleTransientState(): void {
  set(checkResult, null);
  set(draftPlan, null);
  set(missingBrowserMessage, null);
  set(browserReadyForRetry, false);
}

async function handleRefresh(): Promise<void> {
  await runAction(async () => {
    const next = await plugin.request("fafa.refresh", { locale: currentLocale() });
    set(workspaceState, next);
    set(notice, null);
  });
}

async function handleInitLibrary(root?: string): Promise<void> {
  await runAction(async () => {
    const next = await plugin.request("fafa.initLibrary", {
      ...(root ? { root } : {}),
      locale: currentLocale(),
    });
    set(workspaceState, next);
    clearArticleTransientState();
  });
}

async function handleSelectProject(root: string): Promise<void> {
  await runAction(async () => {
    const next = await plugin.request("fafa.selectProject", { root, locale: currentLocale() });
    set(workspaceState, next);
    clearArticleTransientState();
  });
}

async function handleSelectArticle(root: string, articlePath: string): Promise<void> {
  await runAction(async () => {
    const next = await plugin.request("fafa.selectArticle", {
      root,
      articlePath,
      locale: currentLocale(),
    });
    set(workspaceState, next);
    clearArticleTransientState();
  });
}

async function handleOpenConfig(root?: string): Promise<void> {
  await runAction(async () => {
    await plugin.request("fafa.openConfig", root ? { root } : {});
  });
}

async function handleOpenArticle(root: string, articlePath: string): Promise<void> {
  await runAction(async () => {
    await plugin.request("fafa.openArticle", { root, articlePath });
  });
}

async function handlePreview(root: string, articlePath: string): Promise<void> {
  await runAction(async () => {
    const preview = await plugin.request("fafa.previewBuild", {
      root,
      articlePath,
      locale: currentLocale(),
    });
    if (preview) {
      set(notice, {
        tone: "success",
        message: t("preview.copyNotice", { hash: shortHash(preview.buildHash) }),
      });
    }
  });
}

async function handleCheckArticle(root: string, articlePath: string): Promise<void> {
  await runAction(async () => {
    const result = await plugin.request("fafa.checkArticle", { root, articlePath });
    set(checkResult, result);
    set(notice, {
      tone: result.ok ? "success" : "danger",
      message: result.ok
        ? t("article.checkPassed", { warnings: result.warningCount })
        : t("article.checkFailed", { errors: result.errorCount, warnings: result.warningCount }),
    });
  });
}

async function handleProjectDefaultChange(
  root: string,
  patch: { theme?: string; codeTheme?: string; imageCaption?: string },
): Promise<void> {
  await runAction(async () => {
    const next = await plugin.request("fafa.setProjectDefaults", {
      root,
      ...patch,
      locale: currentLocale(),
    });
    set(workspaceState, next);
    set(draftPlan, null);
  });
}

async function handleArticleOptionChange(
  root: string,
  articlePath: string,
  field: "theme" | "codeTheme" | "imageCaption",
  value: string,
): Promise<void> {
  if (!value.trim()) return;
  await runAction(async () => {
    const preview = await plugin.request("fafa.setArticleOption", {
      root,
      articlePath,
      field,
      value: value.trim(),
      locale: currentLocale(),
    });
    set(draftPlan, null);
    set(notice, {
      tone: "success",
      message: t("preview.copyNotice", { hash: shortHash(preview.buildHash) }),
    });
  });
}

async function handleExportArticle(root: string, articlePath: string): Promise<void> {
  await runAction(async () => {
    set(missingBrowserMessage, null);
    set(browserReadyForRetry, false);
    const result = await plugin.request("fafa.exportArticle", {
      root,
      articlePath,
      format: read(exportFormat),
      appearance: read(exportAppearance),
    });
    if (result.status === "missingBrowser") {
      set(missingBrowserMessage, result.errorMessage ?? t("export.missingBrowser"));
      return;
    }
    set(notice, {
      tone: "success",
      message: t("export.succeeded", { path: result.outputPath ?? result.filename ?? "" }),
    });
  });
}

async function handleInstallBrowser(): Promise<void> {
  await runAction(async () => {
    const installed = await plugin.request("fafa.installBrowser");
    set(missingBrowserMessage, null);
    set(browserReadyForRetry, true);
    set(notice, {
      tone: "success",
      message: t("export.browserInstalled", { source: installed.browser.source ?? "managed" }),
    });
  });
}

async function handlePlanDraft(root: string, articlePath: string, accountId?: string): Promise<void> {
  await runAction(async () => {
    const plan = await plugin.request("fafa.planDraft", {
      root,
      articlePath,
      ...(accountId ? { accountId } : {}),
    });
    set(draftPlan, plan);
    const actionLabel = plan.action === "create" ? t("draft.create") : t("draft.update");
    set(notice, {
      tone: "neutral",
      message: t("draft.planSummary", {
        action: actionLabel,
        uploads: plan.uploads,
        reused: plan.reusedUploads,
        hash: shortHash(plan.buildHash),
      }),
    });
  });
}

async function handleConfirmPushDraft(): Promise<void> {
  const plan = read(draftPlan);
  if (!plan) return;
  await runAction(async () => {
    const receipt = await plugin.request("fafa.pushDraft", {
      root: plan.root,
      articlePath: plan.articlePath,
      accountId: plan.accountId,
      expectedBuildHash: plan.buildHash,
      confirmed: true,
    });
    set(draftPlan, null);
    const refreshed = await plugin.request("fafa.state", { locale: currentLocale() });
    set(workspaceState, refreshed);
    set(notice, {
      tone: "success",
      message: t("draft.pushSucceeded", {
        action: receipt.action === "created" ? t("draft.actionCreated") : t("draft.actionUpdated"),
        mediaId: receipt.mediaId,
      }),
    });
  });
}

function openAddAccountForm(): void {
  set(accountForm, {
    mode: "add",
    id: "",
    name: "",
    appId: "",
    appSecret: "",
    test: false,
  });
  set(pendingRemoveAccountId, null);
}

function openEditAccountForm(account: OrcaAccountSummary): void {
  set(accountForm, {
    mode: "edit",
    id: account.id,
    name: account.name,
    appId: account.appId,
    appSecret: "",
    test: account.test,
  });
  set(pendingRemoveAccountId, null);
}

function updateAccountForm(patch: Partial<AccountFormState>): void {
  const current = read(accountForm);
  if (!current) return;
  set(accountForm, { ...current, ...patch });
}

async function handleSaveAccount(): Promise<void> {
  const form = read(accountForm);
  if (!form) return;
  await runAction(async () => {
    const next = await plugin.request("fafa.upsertAccount", {
      id: form.id,
      name: form.name,
      appId: form.appId,
      ...(form.appSecret.trim() ? { appSecret: form.appSecret.trim() } : {}),
      test: form.test,
      locale: currentLocale(),
    });
    set(workspaceState, next);
    set(accountForm, null);
    set(notice, { tone: "success", message: t("account.saved", { id: form.id.trim() }) });
  });
}

async function handleSelectAccount(root: string, accountId: string): Promise<void> {
  await runAction(async () => {
    const next = await plugin.request("fafa.selectAccount", {
      root,
      accountId,
      locale: currentLocale(),
    });
    set(workspaceState, next);
    set(draftPlan, null);
  });
}

async function handleProbeAccount(accountId: string): Promise<void> {
  await runAction(async () => {
    const result = await plugin.request("fafa.probeAccount", { accountId });
    set(notice, {
      tone: "success",
      message: t("account.probeSucceeded", { name: result.name, checkedAt: result.checkedAt }),
    });
  });
}

async function handleConfirmRemoveAccount(accountId: string): Promise<void> {
  await runAction(async () => {
    const next = await plugin.request("fafa.removeAccount", {
      accountId,
      confirmed: true,
      locale: currentLocale(),
    });
    set(workspaceState, next);
    set(pendingRemoveAccountId, null);
    set(draftPlan, null);
    set(notice, { tone: "success", message: t("account.removed", { id: accountId }) });
  });
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    plugin.on("fafa.stateChanged", () => {
      void loadState(false);
    }),
  );
  void loadState(false);
}

export default function FaFaWorkspacePanel() {
  const state = read(workspaceState);
  const isLoading = read(loading);
  const isBusy = read(busy);
  const currentTab = read(activeTab);
  const query = read(searchQuery).trim().toLowerCase();
  const currentNotice = read(notice);
  const currentCheck = read(checkResult);
  const currentPlan = read(draftPlan);
  const browserError = read(missingBrowserMessage);
  const canRetryExport = read(browserReadyForRetry);
  const currentForm = read(accountForm);
  const removingAccountId = read(pendingRemoveAccountId);

  const activeProject = state?.projects.find((project) => project.root === state.activeProjectRoot) ?? null;
  const selectedArticle =
    activeProject?.articles.find((article) => article.path === state?.selectedArticlePath) ?? null;

  const filteredArticles = activeProject
    ? activeProject.articles.filter(
        (article) =>
          !query || article.name.toLowerCase().includes(query) || article.path.toLowerCase().includes(query),
      )
    : [];

  const selectedAccount = state?.accounts.items.find((item) => item.id === state.selectedAccountId) ?? null;

  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Row gap="xs" align="center">
          <Heading level={2}>{t("app.title")}</Heading>
          {activeProject ? <Badge tone="accent">{activeProject.articles.length}</Badge> : null}
        </Row>
        <Row gap="xs" align="center">
          {activeProject ? (
            <IconButton
              icon="settings"
              label={t("action.openConfig")}
              variant="ghost"
              size="sm"
              disabled={isBusy}
              onPress={() => void handleOpenConfig(activeProject.root)}
            />
          ) : null}
          <IconButton
            icon="refresh"
            label={t("action.refresh")}
            variant="ghost"
            size="sm"
            disabled={isBusy}
            onPress={() => void handleRefresh()}
          />
        </Row>
      </Row>

      {currentNotice ? (
        <Callout tone={currentNotice.tone} title={currentNotice.title}>
          <Text size="xs">{currentNotice.message}</Text>
        </Callout>
      ) : null}

      {isLoading && !state ? (
        <Row gap="sm" align="center">
          <Spinner label={t("app.title")} />
          <Text muted size="sm">
            {t("app.subtitle")}
          </Text>
        </Row>
      ) : null}

      {state?.focusedWorkspace && state.focusedWorkspace.path && !state.focusedWorkspace.hasConfig ? (
        <Callout tone="neutral" icon="folder">
          <Stack gap="xs">
            <Text size="xs">{t("project.initHint", { name: state.focusedWorkspace.name })}</Text>
            <Row gap="xs">
              <Button
                size="xs"
                variant="outline"
                icon="add"
                disabled={isBusy}
                onPress={() => void handleInitLibrary(state.focusedWorkspace?.path ?? undefined)}
              >
                {t("action.initLibrary")}
              </Button>
            </Row>
          </Stack>
        </Callout>
      ) : null}

      {state && state.projects.length === 0 ? (
        <EmptyState icon="book" title={t("project.emptyTitle")} description={t("project.emptyDescription")}>
          <Row gap="xs">
            {state.focusedWorkspace?.path ? (
              <Button
                size="sm"
                icon="add"
                disabled={isBusy}
                onPress={() => void handleInitLibrary(state.focusedWorkspace?.path ?? undefined)}
              >
                {t("action.initLibrary")}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              icon="refresh"
              disabled={isBusy}
              onPress={() => void handleRefresh()}
            >
              {t("action.refresh")}
            </Button>
          </Row>
        </EmptyState>
      ) : null}

      {state && state.projects.length > 0 ? (
        <Stack gap="sm">
          {state.projects.length > 1 ? (
            <Select
              label={t("project.label")}
              value={state.activeProjectRoot ?? undefined}
              options={state.projects.map((project) => ({
                value: project.root,
                label: `${project.name} (${project.articles.length})`,
              }))}
              disabled={isBusy}
              onChange={(value) => void handleSelectProject(value)}
            />
          ) : activeProject ? (
            <Row justify="between" align="center">
              <Text size="xs" muted truncate>
                {activeProject.name}
              </Text>
              <Badge tone="neutral">{activeProject.theme}</Badge>
            </Row>
          ) : null}

          <Tabs label={t("app.title")} value={currentTab} onChange={(value) => set(activeTab, value)}>
            <Tab value="articles" label={t("tab.articles")} icon="file-text">
              <Stack gap="md">
                {activeProject ? (
                  <>
                    <Input
                      label={t("article.search")}
                      labelHidden
                      type="search"
                      value={read(searchQuery)}
                      placeholder={t("article.searchPlaceholder")}
                      onChange={(value) => set(searchQuery, value)}
                    />

                    {filteredArticles.length === 0 ? (
                      <EmptyState
                        icon="file-text"
                        title={t("article.emptyTitle")}
                        description={t("article.emptyDescription")}
                      />
                    ) : (
                      <List label={t("tab.articles")}>
                        {filteredArticles.map((article) => (
                          <ListItem
                            key={article.path}
                            title={article.name}
                            description={article.path}
                            icon="file-text"
                            current={article.path === state.selectedArticlePath}
                            onPress={() => void handleSelectArticle(activeProject.root, article.path)}
                          />
                        ))}
                      </List>
                    )}

                    {selectedArticle ? (
                      <Stack gap="sm">
                        <Card title={selectedArticle.name} description={selectedArticle.path}>
                          <Stack gap="sm">
                            <Row gap="xs" wrap>
                              <Button
                                size="xs"
                                variant="outline"
                                icon="edit"
                                disabled={isBusy}
                                onPress={() =>
                                  void handleOpenArticle(activeProject.root, selectedArticle.path)
                                }
                              >
                                {t("action.openEditor")}
                              </Button>
                              <Button
                                size="xs"
                                variant="outline"
                                icon="file-text"
                                disabled={isBusy}
                                onPress={() => void handlePreview(activeProject.root, selectedArticle.path)}
                              >
                                {t("action.preview")}
                              </Button>
                              <Button
                                size="xs"
                                variant="outline"
                                icon="check"
                                disabled={isBusy}
                                onPress={() =>
                                  void handleCheckArticle(activeProject.root, selectedArticle.path)
                                }
                              >
                                {t("action.check")}
                              </Button>
                            </Row>

                            {currentCheck && currentCheck.articlePath === selectedArticle.path ? (
                              <Callout
                                tone={currentCheck.ok ? "success" : "danger"}
                                title={t("article.diagnostics")}
                              >
                                <Stack gap="xs">
                                  <Text size="xs">
                                    {currentCheck.ok
                                      ? t("article.checkPassed", {
                                          warnings: currentCheck.warningCount,
                                        })
                                      : t("article.checkFailed", {
                                          errors: currentCheck.errorCount,
                                          warnings: currentCheck.warningCount,
                                        })}
                                  </Text>
                                  {currentCheck.diagnostics.slice(0, 6).map((item) => (
                                    <Text
                                      key={`${item.code}-${item.line ?? 0}-${item.message}`}
                                      size="xs"
                                      tone={
                                        item.severity === "error"
                                          ? "danger"
                                          : item.severity === "warning"
                                            ? "warning"
                                            : "neutral"
                                      }
                                    >
                                      {item.line !== undefined ? `L${item.line} ` : ""}[{item.code}]{" "}
                                      {item.message}
                                    </Text>
                                  ))}
                                </Stack>
                              </Callout>
                            ) : null}

                            <Separator />

                            <Collapsible title={t("article.overrides")}>
                              <Stack gap="sm">
                                <Select
                                  label={t("article.theme")}
                                  value={activeProject.theme}
                                  options={state.presets.themes.map((preset) => ({
                                    value: preset.id,
                                    label: preset.name,
                                  }))}
                                  disabled={isBusy}
                                  onChange={(value) =>
                                    void handleArticleOptionChange(
                                      activeProject.root,
                                      selectedArticle.path,
                                      "theme",
                                      value,
                                    )
                                  }
                                />
                                <Row gap="xs" align="end">
                                  <Input
                                    label={t("article.customTheme")}
                                    value={read(customThemePath)}
                                    placeholder={t("article.customThemePlaceholder")}
                                    disabled={isBusy}
                                    onChange={(value) => set(customThemePath, value)}
                                  />
                                  <Button
                                    size="xs"
                                    variant="outline"
                                    disabled={isBusy || !read(customThemePath).trim()}
                                    onPress={() =>
                                      void handleArticleOptionChange(
                                        activeProject.root,
                                        selectedArticle.path,
                                        "theme",
                                        read(customThemePath),
                                      )
                                    }
                                  >
                                    {t("action.applyCustomTheme")}
                                  </Button>
                                </Row>
                                <Select
                                  label={t("article.codeTheme")}
                                  value={activeProject.codeTheme}
                                  options={state.presets.codeThemes.map((preset) => ({
                                    value: preset.id,
                                    label: preset.name,
                                  }))}
                                  disabled={isBusy}
                                  onChange={(value) =>
                                    void handleArticleOptionChange(
                                      activeProject.root,
                                      selectedArticle.path,
                                      "codeTheme",
                                      value,
                                    )
                                  }
                                />
                                <Select
                                  label={t("article.imageCaption")}
                                  value={activeProject.imageCaption}
                                  options={state.presets.imageCaptions.map((preset) => ({
                                    value: preset.id,
                                    label: preset.name,
                                  }))}
                                  disabled={isBusy}
                                  onChange={(value) =>
                                    void handleArticleOptionChange(
                                      activeProject.root,
                                      selectedArticle.path,
                                      "imageCaption",
                                      value,
                                    )
                                  }
                                />
                              </Stack>
                            </Collapsible>

                            <Collapsible title={t("export.section")}>
                              <Stack gap="sm">
                                <Select
                                  label={t("export.format")}
                                  value={read(exportFormat)}
                                  options={[
                                    { value: "html", label: t("export.formatHtml") },
                                    { value: "pdf", label: t("export.formatPdf") },
                                    { value: "png", label: t("export.formatPng") },
                                  ]}
                                  disabled={isBusy}
                                  onChange={(value) => {
                                    if (value === "html" || value === "pdf" || value === "png") {
                                      set(exportFormat, value);
                                    }
                                  }}
                                />
                                <RadioGroup
                                  label={t("export.appearance")}
                                  orientation="horizontal"
                                  value={read(exportAppearance)}
                                  options={[
                                    { value: "day", label: t("export.day") },
                                    { value: "night", label: t("export.night") },
                                  ]}
                                  disabled={isBusy}
                                  onChange={(value) => {
                                    if (value === "day" || value === "night") {
                                      set(exportAppearance, value);
                                    }
                                  }}
                                />
                                <Row gap="xs">
                                  <Button
                                    size="xs"
                                    icon="download"
                                    disabled={isBusy}
                                    onPress={() =>
                                      void handleExportArticle(activeProject.root, selectedArticle.path)
                                    }
                                  >
                                    {canRetryExport ? t("action.retryExport") : t("action.export")}
                                  </Button>
                                </Row>
                                {browserError ? (
                                  <Callout tone="warning" title={t("export.missingBrowser")}>
                                    <Stack gap="xs">
                                      <Text size="xs">{browserError}</Text>
                                      <Row gap="xs">
                                        <Button
                                          size="xs"
                                          variant="outline"
                                          icon="download"
                                          disabled={isBusy}
                                          onPress={() => void handleInstallBrowser()}
                                        >
                                          {t("action.installBrowser")}
                                        </Button>
                                      </Row>
                                    </Stack>
                                  </Callout>
                                ) : null}
                              </Stack>
                            </Collapsible>

                            <Separator />

                            <Stack gap="xs">
                              <Row justify="between" align="center">
                                <Text size="sm" weight="semibold">
                                  {t("draft.section")}
                                </Text>
                                {selectedAccount ? (
                                  <Badge tone="neutral">{selectedAccount.name}</Badge>
                                ) : null}
                              </Row>
                              <Text muted size="xs">
                                {t("draft.boundary")}
                              </Text>
                              {state.accounts.items.length === 0 ? (
                                <Text tone="warning" size="xs">
                                  {t("draft.noAccount")}
                                </Text>
                              ) : (
                                <Row gap="xs">
                                  <Button
                                    size="xs"
                                    variant="outline"
                                    icon="search"
                                    disabled={isBusy}
                                    onPress={() =>
                                      void handlePlanDraft(
                                        activeProject.root,
                                        selectedArticle.path,
                                        state.selectedAccountId ?? undefined,
                                      )
                                    }
                                  >
                                    {t("action.planDraft")}
                                  </Button>
                                </Row>
                              )}

                              {currentPlan && currentPlan.articlePath === selectedArticle.path ? (
                                <Callout tone="accent" title={t("draft.confirmTitle")}>
                                  <Stack gap="xs">
                                    <Text size="xs">
                                      {t("draft.confirmBody", {
                                        account: currentPlan.accountName,
                                        action:
                                          currentPlan.action === "create"
                                            ? t("draft.create")
                                            : t("draft.update"),
                                        hash: shortHash(currentPlan.buildHash),
                                        uploads: currentPlan.uploads,
                                        reused: currentPlan.reusedUploads,
                                      })}
                                    </Text>
                                    <Row gap="xs">
                                      <Button
                                        size="xs"
                                        tone="accent"
                                        icon="upload"
                                        disabled={isBusy}
                                        onPress={() => void handleConfirmPushDraft()}
                                      >
                                        {t("action.confirmPush")}
                                      </Button>
                                      <Button
                                        size="xs"
                                        variant="ghost"
                                        disabled={isBusy}
                                        onPress={() => set(draftPlan, null)}
                                      >
                                        {t("action.cancel")}
                                      </Button>
                                    </Row>
                                  </Stack>
                                </Callout>
                              ) : null}
                            </Stack>
                          </Stack>
                        </Card>
                      </Stack>
                    ) : (
                      <Text muted size="xs">
                        {t("article.selectPrompt")}
                      </Text>
                    )}

                    <Collapsible title={t("project.defaults")}>
                      <Stack gap="sm">
                        <Select
                          label={t("project.theme")}
                          value={activeProject.theme}
                          options={state.presets.themes.map((preset) => ({
                            value: preset.id,
                            label: preset.name,
                          }))}
                          disabled={isBusy}
                          onChange={(value) =>
                            void handleProjectDefaultChange(activeProject.root, { theme: value })
                          }
                        />
                        <Select
                          label={t("project.codeTheme")}
                          value={activeProject.codeTheme}
                          options={state.presets.codeThemes.map((preset) => ({
                            value: preset.id,
                            label: preset.name,
                          }))}
                          disabled={isBusy}
                          onChange={(value) =>
                            void handleProjectDefaultChange(activeProject.root, {
                              codeTheme: value,
                            })
                          }
                        />
                        <Select
                          label={t("project.imageCaption")}
                          value={activeProject.imageCaption}
                          options={state.presets.imageCaptions.map((preset) => ({
                            value: preset.id,
                            label: preset.name,
                          }))}
                          disabled={isBusy}
                          onChange={(value) =>
                            void handleProjectDefaultChange(activeProject.root, {
                              imageCaption: value,
                            })
                          }
                        />
                      </Stack>
                    </Collapsible>
                  </>
                ) : null}
              </Stack>
            </Tab>

            <Tab value="accounts" label={t("tab.accounts")} icon="plug">
              <Stack gap="sm">
                <Row justify="between" align="center">
                  <Text size="sm" weight="semibold">
                    {t("tab.accounts")}
                  </Text>
                  <Button
                    size="xs"
                    icon="add"
                    variant="outline"
                    disabled={isBusy}
                    onPress={openAddAccountForm}
                  >
                    {t("action.addAccount")}
                  </Button>
                </Row>

                {currentForm ? (
                  <Card
                    title={
                      currentForm.mode === "add"
                        ? t("account.formAddTitle")
                        : t("account.formEditTitle", { id: currentForm.id })
                    }
                  >
                    <Stack gap="sm">
                      <Input
                        label={t("account.id")}
                        value={currentForm.id}
                        placeholder={t("account.idPlaceholder")}
                        disabled={isBusy || currentForm.mode === "edit"}
                        onChange={(value) => updateAccountForm({ id: value })}
                      />
                      <Input
                        label={t("account.name")}
                        value={currentForm.name}
                        placeholder={t("account.namePlaceholder")}
                        disabled={isBusy}
                        onChange={(value) => updateAccountForm({ name: value })}
                      />
                      <Input
                        label={t("account.appId")}
                        value={currentForm.appId}
                        disabled={isBusy}
                        onChange={(value) => updateAccountForm({ appId: value })}
                      />
                      <Input
                        label={t("account.appSecret")}
                        type="password"
                        value={currentForm.appSecret}
                        placeholder={
                          currentForm.mode === "edit"
                            ? t("account.appSecretKeep")
                            : t("account.appSecretPlaceholder")
                        }
                        disabled={isBusy}
                        onChange={(value) => updateAccountForm({ appSecret: value })}
                      />
                      <Switch
                        label={t("account.testAccount")}
                        checked={currentForm.test}
                        disabled={isBusy}
                        onChange={(checked) => updateAccountForm({ test: checked })}
                      />
                      <Row gap="xs">
                        <Button size="xs" disabled={isBusy} onPress={() => void handleSaveAccount()}>
                          {t("action.save")}
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled={isBusy}
                          onPress={() => set(accountForm, null)}
                        >
                          {t("action.cancel")}
                        </Button>
                      </Row>
                    </Stack>
                  </Card>
                ) : null}

                {state.accounts.items.length === 0 ? (
                  <EmptyState
                    icon="plug"
                    title={t("account.emptyTitle")}
                    description={t("account.emptyDescription")}
                  />
                ) : (
                  <Stack gap="xs">
                    {state.accounts.items.map((account) => {
                      const isSelected = account.id === state.selectedAccountId;
                      const isDefault = account.id === state.accounts.defaultAccount;
                      return (
                        <Box key={account.id} border radius="md" padding="sm" gap="xs">
                          <Row justify="between" align="center" wrap>
                            <Stack gap="none">
                              <Text size="sm" weight="medium">
                                {account.name}
                              </Text>
                              <Text size="xs" muted>
                                {account.id} · {account.appId}
                              </Text>
                            </Stack>
                            <Row gap="xs">
                              {isSelected ? <Badge tone="accent">{t("account.selectedBadge")}</Badge> : null}
                              {isDefault ? <Badge tone="neutral">{t("account.defaultBadge")}</Badge> : null}
                              <Badge tone={account.test ? "warning" : "success"}>
                                {account.test ? t("account.testAccount") : t("account.productionAccount")}
                              </Badge>
                            </Row>
                          </Row>
                          <Row gap="xs" wrap>
                            {activeProject && !isSelected ? (
                              <Button
                                size="xs"
                                variant="outline"
                                disabled={isBusy}
                                onPress={() => void handleSelectAccount(activeProject.root, account.id)}
                              >
                                {t("action.useAccount")}
                              </Button>
                            ) : null}
                            <Button
                              size="xs"
                              variant="ghost"
                              disabled={isBusy}
                              onPress={() => void handleProbeAccount(account.id)}
                            >
                              {t("action.probeAccount")}
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              disabled={isBusy}
                              onPress={() => openEditAccountForm(account)}
                            >
                              {t("action.editAccount")}
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              tone="danger"
                              disabled={isBusy}
                              onPress={() => set(pendingRemoveAccountId, account.id)}
                            >
                              {t("action.removeAccount")}
                            </Button>
                          </Row>
                          {removingAccountId === account.id ? (
                            <Callout tone="danger">
                              <Stack gap="xs">
                                <Text size="xs">
                                  {t("account.removeConfirm", {
                                    name: account.name,
                                    id: account.id,
                                  })}
                                </Text>
                                <Row gap="xs">
                                  <Button
                                    size="xs"
                                    tone="danger"
                                    disabled={isBusy}
                                    onPress={() => void handleConfirmRemoveAccount(account.id)}
                                  >
                                    {t("action.confirmRemove")}
                                  </Button>
                                  <Button
                                    size="xs"
                                    variant="ghost"
                                    disabled={isBusy}
                                    onPress={() => set(pendingRemoveAccountId, null)}
                                  >
                                    {t("action.cancel")}
                                  </Button>
                                </Row>
                              </Stack>
                            </Callout>
                          ) : null}
                        </Box>
                      );
                    })}
                  </Stack>
                )}
              </Stack>
            </Tab>

            <Tab value="operations" label={t("tab.operations")} icon="activity">
              <Stack gap="xs">
                {state.operations.length === 0 ? (
                  <EmptyState
                    icon="activity"
                    title={t("operations.emptyTitle")}
                    description={t("operations.emptyDescription")}
                  />
                ) : (
                  state.operations.map((operation) => {
                    const timestamp = Date.parse(operation.startedAt);
                    const tone =
                      operation.status === "succeeded"
                        ? "success"
                        : operation.status === "failed"
                          ? "danger"
                          : "warning";
                    const statusText =
                      operation.status === "succeeded"
                        ? t("operations.statusSucceeded")
                        : operation.status === "failed"
                          ? t("operations.statusFailed")
                          : t("operations.statusRunning");
                    return (
                      <Box key={operation.id} border radius="md" padding="sm" gap="xs">
                        <Row justify="between" align="center" wrap>
                          <Row gap="xs" align="center">
                            <Badge tone={tone}>{statusText}</Badge>
                            <Text size="xs" weight="medium">
                              {operation.type}
                            </Text>
                          </Row>
                          {Number.isFinite(timestamp) ? (
                            <Text size="xs" muted>
                              <RelativeTime at={timestamp} format="short" />
                            </Text>
                          ) : null}
                        </Row>
                        {operation.articleId || operation.accountId ? (
                          <Text size="xs" muted>
                            {[operation.articleId, operation.accountId].filter(Boolean).join(" · ")}
                          </Text>
                        ) : null}
                        {operation.errorMessage ? (
                          <Text size="xs" tone="danger">
                            {operation.errorCode ? `[${operation.errorCode}] ` : ""}
                            {operation.errorMessage}
                          </Text>
                        ) : null}
                      </Box>
                    );
                  })
                )}
              </Stack>
            </Tab>
          </Tabs>
        </Stack>
      ) : null}
    </Stack>
  );
}
