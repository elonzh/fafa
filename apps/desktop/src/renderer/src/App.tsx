import type { DraftPushPlan, OperationRecord } from "@fafa/application";
import type { AccountConfig } from "@fafa/config";
import type { DraftReceipt } from "@fafa/domain";
import type { SupportedLocale } from "@fafa/i18n";
import {
  ActivityIcon,
  AlertCircleIcon,
  CheckCircle2Icon,
  ExternalLinkIcon,
  FileTextIcon,
  FolderOpenIcon,
  HistoryIcon,
  LibraryIcon,
  LoaderCircleIcon,
  MonitorIcon,
  PlusIcon,
  RefreshCwIcon,
  SaveIcon,
  SendIcon,
  SettingsIcon,
  SmartphoneIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ContentTree, type ContentTreeTarget } from "@/components/content-tree";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { desktopTranslator, initialDesktopLocale, operationStatusLabel, operationTypeLabel } from "@/i18n";
import type {
  ContentLibrarySnapshot,
  DesktopBuild,
  ProjectSnapshot,
  RecentProject,
  SaveAccountInput,
  SourceDocument,
} from "../../shared.js";

const emptyAccount: SaveAccountInput = { id: "", name: "", appId: "", appSecret: "", test: false };
const DEFAULT_SIDEBAR_WIDTH = 280;
const MIN_SIDEBAR_WIDTH = 220;
const MAX_SIDEBAR_WIDTH = 440;

function errorMessage(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

function shortHash(hash: string): string {
  return hash.slice(0, 10);
}

function initialSidebarWidth(): number {
  const stored = Number.parseInt(localStorage.getItem("fafa.sidebarWidth") ?? "", 10);
  return Number.isFinite(stored)
    ? Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, stored))
    : DEFAULT_SIDEBAR_WIDTH;
}

export function App(): React.JSX.Element {
  const [locale, setLocale] = useState<SupportedLocale>(initialDesktopLocale);
  const t = useMemo(() => desktopTranslator(locale), [locale]);
  const tRef = useRef(t);
  tRef.current = t;
  const [project, setProject] = useState<ProjectSnapshot>();
  const [recentProjects, setRecentProjects] = useState<RecentProject[]>([]);
  const [libraries, setLibraries] = useState<Record<string, ContentLibrarySnapshot>>({});
  const [accounts, setAccounts] = useState<AccountConfig[]>([]);
  const [selectedDocument, setSelectedDocument] = useState("");
  const [selectedAccount, setSelectedAccount] = useState("");
  const [source, setSource] = useState<SourceDocument>();
  const [markdown, setMarkdown] = useState("");
  const [build, setBuild] = useState<DesktopBuild>();
  const [plan, setPlan] = useState<DraftPushPlan>();
  const [receipt, setReceipt] = useState<DraftReceipt>();
  const [operations, setOperations] = useState<OperationRecord[]>([]);
  const [previewWidth, setPreviewWidth] = useState<360 | 720>(360);
  const [sidebarWidth, setSidebarWidth] = useState(initialSidebarWidth);
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [initialized, setInitialized] = useState(false);
  const [accountPanelOpen, setAccountPanelOpen] = useState(false);
  const [accountForm, setAccountForm] = useState<SaveAccountInput>(emptyAccount);
  const changeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const sourceLoadToken = useRef(0);

  const currentDocument = useMemo(
    () => project?.documents.find((candidate) => candidate.path === selectedDocument),
    [project, selectedDocument],
  );
  const article = useMemo(
    () => project?.articles.find((candidate) => candidate.path === selectedDocument),
    [project, selectedDocument],
  );
  const dirty = Boolean(source && markdown !== source.markdown);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const projectRoot = project?.root;

  const runBuild = useCallback(async (articlePath: string) => {
    setWorking(tRef.current("working.rebuild"));
    setError("");
    try {
      const next = await window.fafa.build(articlePath);
      setBuild(next);
      setPlan(undefined);
      setReceipt(undefined);
    } catch (cause) {
      setBuild(undefined);
      setError(errorMessage(cause));
    } finally {
      setWorking("");
    }
  }, []);

  const inspectRecentProjects = useCallback(
    async (items: RecentProject[], active?: ContentLibrarySnapshot) => {
      const inspected = await Promise.allSettled(
        items.map((item) =>
          active?.root === item.path ? Promise.resolve(active) : window.fafa.inspectProject(item.path),
        ),
      );
      const next: Record<string, ContentLibrarySnapshot> = {};
      for (const result of inspected) {
        if (result.status === "fulfilled") next[result.value.root] = result.value;
      }
      setLibraries(next);
    },
    [],
  );

  const openProjectPath = useCallback(
    async (path: string, automatic = false, documentPath?: string, discardAlreadyConfirmed = false) => {
      if (
        !automatic &&
        !discardAlreadyConfirmed &&
        dirtyRef.current &&
        !window.confirm(tRef.current("confirm.discardLibrary"))
      ) {
        return;
      }
      setWorking(automatic ? tRef.current("working.restoreLibrary") : tRef.current("working.openLibrary"));
      setError("");
      try {
        const next = await window.fafa.openProject(path);
        setProject(next);
        setAccounts(next.accounts);
        setOperations(next.operations);
        setSelectedAccount(next.defaultAccount ?? "");
        setSelectedDocument(
          next.documents.some((document) => document.path === documentPath)
            ? (documentPath ?? "")
            : (next.documents[0]?.path ?? ""),
        );
        setBuild(undefined);
        setPlan(undefined);
        setReceipt(undefined);
        const recent = await window.fafa.listRecentProjects();
        setRecentProjects(recent);
        void inspectRecentProjects(recent, next);
      } catch (cause) {
        const recent = await window.fafa.forgetRecentProject(path);
        setRecentProjects(recent);
        void inspectRecentProjects(recent);
        setError(
          automatic
            ? tRef.current("error.restoreLibrary", { path, message: errorMessage(cause) })
            : errorMessage(cause),
        );
      } finally {
        setWorking("");
      }
    },
    [inspectRecentProjects],
  );

  const refreshAccounts = useCallback(async () => {
    const next = await window.fafa.listAccounts();
    setAccounts(next.accounts);
    if (!selectedAccount && next.defaultAccount) setSelectedAccount(next.defaultAccount);
  }, [selectedAccount]);

  const saveMarkdown = useCallback(async () => {
    if (!source || markdown === source.markdown) return;
    setWorking(tRef.current("working.saveMarkdown"));
    setError("");
    try {
      const saved = await window.fafa.saveSource(source.path, markdown, source.revision);
      setSource(saved);
      setMarkdown(saved.markdown);
      if (article) await runBuild(article.path);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setWorking("");
    }
  }, [article, markdown, runBuild, source]);

  useEffect(() => {
    void (async () => {
      try {
        const [recent, configuredAccounts] = await Promise.all([
          window.fafa.listRecentProjects(),
          window.fafa.listAccounts(),
        ]);
        setRecentProjects(recent);
        setAccounts(configuredAccounts.accounts);
        if (configuredAccounts.defaultAccount) setSelectedAccount(configuredAccounts.defaultAccount);
        if (recent[0]) await openProjectPath(recent[0].path, true);
        else setLibraries({});
      } catch (cause) {
        setError(errorMessage(cause));
      } finally {
        setInitialized(true);
      }
    })();
  }, [openProjectPath]);

  useEffect(() => {
    if (!projectRoot || !selectedDocument) {
      setSource(undefined);
      setMarkdown("");
      return;
    }
    const token = ++sourceLoadToken.current;
    setWorking(tRef.current("working.readMarkdown"));
    void window.fafa
      .readSource(selectedDocument)
      .then((next) => {
        if (sourceLoadToken.current !== token) return;
        setSource(next);
        setMarkdown(next.markdown);
      })
      .catch((cause: unknown) => {
        if (sourceLoadToken.current === token) setError(errorMessage(cause));
      })
      .finally(() => {
        if (sourceLoadToken.current === token) setWorking("");
      });
  }, [projectRoot, selectedDocument]);

  useEffect(() => {
    document.documentElement.lang = locale;
    localStorage.setItem("fafa.language", locale);
  }, [locale]);

  useEffect(() => {
    if (article) void runBuild(article.path);
    else {
      setBuild(undefined);
      setPlan(undefined);
      setReceipt(undefined);
    }
  }, [article, runBuild]);

  useEffect(() => {
    return window.fafa.onProjectChanged(() => {
      if (changeTimer.current) clearTimeout(changeTimer.current);
      changeTimer.current = setTimeout(async () => {
        try {
          const next = await window.fafa.refreshProject();
          setProject(next);
          setLibraries((current) => ({ ...current, [next.root]: next }));
          setOperations(next.operations);
          const nextPath = next.documents.some((item) => item.path === selectedDocument)
            ? selectedDocument
            : (next.documents[0]?.path ?? "");
          if (nextPath !== selectedDocument) {
            setSelectedDocument(nextPath);
          } else if (nextPath && !dirtyRef.current) {
            const nextSource = await window.fafa.readSource(nextPath);
            setSource(nextSource);
            setMarkdown(nextSource.markdown);
          }
        } catch (cause) {
          setError(errorMessage(cause));
        }
      }, 450);
    });
  }, [selectedDocument]);

  useEffect(() => {
    function handleSaveShortcut(event: KeyboardEvent): void {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveMarkdown();
      }
    }
    window.addEventListener("keydown", handleSaveShortcut);
    return () => window.removeEventListener("keydown", handleSaveShortcut);
  }, [saveMarkdown]);

  async function chooseProject(): Promise<void> {
    const path = await window.fafa.chooseProject();
    if (path) await openProjectPath(path);
  }

  function selectDocument(path: string): boolean {
    if (path === selectedDocument) return true;
    if (dirty && !window.confirm(t("confirm.discardDocument"))) {
      return false;
    }
    setSelectedDocument(path);
    return true;
  }

  function selectTreeTarget(target: ContentTreeTarget): boolean {
    if (target.projectRoot === project?.root) {
      return target.documentPath ? selectDocument(target.documentPath) : true;
    }
    if (dirty && !window.confirm(t("confirm.discardLibrary"))) {
      return false;
    }
    void openProjectPath(target.projectRoot, false, target.documentPath, true);
    return true;
  }

  function beginSidebarResize(event: React.PointerEvent<HTMLButtonElement>): void {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = sidebarWidth;
    document.body.classList.add("resizing-sidebar");

    function move(moveEvent: PointerEvent): void {
      const width = Math.min(
        MAX_SIDEBAR_WIDTH,
        Math.max(MIN_SIDEBAR_WIDTH, startWidth + moveEvent.clientX - startX),
      );
      setSidebarWidth(width);
    }

    function finish(): void {
      document.body.classList.remove("resizing-sidebar");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      setSidebarWidth((width) => {
        localStorage.setItem("fafa.sidebarWidth", String(width));
        return width;
      });
    }

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish, { once: true });
  }

  function resizeSidebarWithKeyboard(event: React.KeyboardEvent<HTMLButtonElement>): void {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const delta = event.key === "ArrowLeft" ? -16 : 16;
    setSidebarWidth((width) => {
      const next = Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, width + delta));
      localStorage.setItem("fafa.sidebarWidth", String(next));
      return next;
    });
  }

  async function planDraft(): Promise<void> {
    if (!article) return;
    setWorking(t("working.planDraft"));
    setError("");
    try {
      setPlan(await window.fafa.planDraft(article.path, selectedAccount || undefined));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setWorking("");
    }
  }

  async function pushDraft(): Promise<void> {
    if (!article || !plan || plan.buildHash !== build?.buildHash) return;
    setWorking(t("working.pushDraft"));
    setError("");
    try {
      const next = await window.fafa.pushDraft(article.path, selectedAccount || undefined);
      setReceipt(next);
      setPlan(undefined);
      setOperations(await window.fafa.listOperations());
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setWorking("");
    }
  }

  async function saveAccount(): Promise<void> {
    setWorking(t("working.saveAccount"));
    setError("");
    try {
      await window.fafa.saveAccount(accountForm);
      setAccountForm(emptyAccount);
      await refreshAccounts();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setWorking("");
    }
  }

  async function probeAccount(id: string): Promise<void> {
    setWorking(t("working.probeAccount", { id }));
    setError("");
    try {
      const result = await window.fafa.probeAccount(id);
      const message = result.ok
        ? t("account.available", { id, checkedAt: result.checkedAt })
        : t("account.unavailable", { id });
      setSuccessMessage(result.ok ? message : "");
      setError(message);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setWorking("");
    }
  }

  async function removeConfiguredAccount(id: string): Promise<void> {
    if (!window.confirm(t("confirm.removeAccount", { id }))) return;
    setWorking(t("working.removeAccount", { id }));
    setError("");
    try {
      await window.fafa.removeAccount(id);
      if (selectedAccount === id) setSelectedAccount("");
      await refreshAccounts();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setWorking("");
    }
  }

  async function openSource(): Promise<void> {
    if (!selectedDocument) return;
    try {
      await window.fafa.openSource(selectedDocument);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  return (
    <main
      className="grid h-full min-h-0 overflow-hidden bg-background text-foreground"
      style={{ gridTemplateColumns: `${sidebarWidth}px 4px minmax(0, 1fr)` }}
    >
      <aside className="relative flex min-h-0 flex-col bg-muted/30">
        <div className="app-drag flex h-12 shrink-0 items-center justify-between pb-1 pl-20 pr-3 pt-2">
          <div className="flex items-center gap-2">
            <div className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <SendIcon className="size-3.5" />
            </div>
            <strong className="text-sm font-semibold">FaFa</strong>
          </div>
          <Button
            className="app-no-drag"
            variant="ghost"
            size="icon-sm"
            title={t("sidebar.openLibrary")}
            onClick={() => void chooseProject()}
          >
            <PlusIcon />
          </Button>
        </div>

        <div className="flex h-9 shrink-0 items-center px-3">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t("sidebar.libraries")}
          </span>
        </div>
        <div className="min-h-0 flex-1 px-1 pb-2">
          {recentProjects.length ? (
            <ContentTree
              projects={recentProjects}
              libraries={libraries}
              activeRoot={project?.root}
              selectedPath={selectedDocument}
              onSelect={selectTreeTarget}
              t={t}
            />
          ) : (
            <div className="flex h-full items-center justify-center px-5 text-center text-xs leading-5 text-muted-foreground">
              {t("sidebar.empty")}
            </div>
          )}
        </div>

        {accountPanelOpen && (
          <Card className="absolute bottom-14 left-2 right-2 z-50 max-h-[70%] overflow-hidden shadow-xl">
            <CardHeader className="flex flex-row items-center justify-between py-2">
              <CardTitle className="text-sm">{t("sidebar.accounts")}</CardTitle>
              <Button variant="ghost" size="icon-sm" onClick={() => setAccountPanelOpen(false)}>
                <XIcon />
              </Button>
            </CardHeader>
            <ScrollArea className="min-h-0">
              <CardContent className="max-h-[480px] space-y-3">
                {accounts.map((item) => (
                  <div className="rounded-md border p-2" key={item.id}>
                    <div className="truncate text-xs font-medium">{item.name}</div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {item.id} · {item.appId}
                    </div>
                    <div className="mt-2 flex gap-1">
                      <Button variant="ghost" size="sm" onClick={() => void probeAccount(item.id)}>
                        <ActivityIcon />
                        {t("account.probe")}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => void removeConfiguredAccount(item.id)}
                      >
                        <Trash2Icon />
                        {t("account.remove")}
                      </Button>
                    </div>
                  </div>
                ))}
                <div className="space-y-2 border-t pt-3">
                  <Input
                    className="h-8 text-xs"
                    placeholder={t("account.id")}
                    value={accountForm.id}
                    onChange={(event) => setAccountForm({ ...accountForm, id: event.target.value })}
                  />
                  <Input
                    className="h-8 text-xs"
                    placeholder={t("account.name")}
                    value={accountForm.name}
                    onChange={(event) => setAccountForm({ ...accountForm, name: event.target.value })}
                  />
                  <Input
                    className="h-8 text-xs"
                    placeholder={t("account.appId")}
                    value={accountForm.appId}
                    onChange={(event) => setAccountForm({ ...accountForm, appId: event.target.value })}
                  />
                  <Input
                    className="h-8 text-xs"
                    type="password"
                    placeholder={t("account.secret")}
                    value={accountForm.appSecret ?? ""}
                    onChange={(event) => setAccountForm({ ...accountForm, appSecret: event.target.value })}
                  />
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      className="size-4 rounded border-input accent-primary"
                      checked={accountForm.test}
                      onChange={(event) => setAccountForm({ ...accountForm, test: event.target.checked })}
                    />
                    {t("account.test")}
                  </label>
                  <Button
                    size="sm"
                    className="w-full"
                    disabled={
                      !accountForm.id || !accountForm.name || !accountForm.appId || !accountForm.appSecret
                    }
                    onClick={() => void saveAccount()}
                  >
                    {t("account.save")}
                  </Button>
                </div>
              </CardContent>
            </ScrollArea>
          </Card>
        )}

        <div className="flex shrink-0 items-center gap-1 border-t bg-background p-2">
          <Select
            value={selectedAccount || "__auto"}
            onValueChange={(value) => setSelectedAccount(value === "__auto" ? "" : value)}
          >
            <SelectTrigger className="min-w-0 flex-1">
              <SelectValue placeholder={t("account.select")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__auto">{t("account.default")}</SelectItem>
              {accounts.map((item) => (
                <SelectItem value={item.id} key={item.id}>
                  {item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={locale} onValueChange={(value) => setLocale(value as SupportedLocale)}>
            <SelectTrigger className="w-[76px]" aria-label={t("language.label")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="zh-CN">{t("language.chinese")}</SelectItem>
              <SelectItem value="en">{t("language.english")}</SelectItem>
            </SelectContent>
          </Select>
          <Button
            variant={accountPanelOpen ? "secondary" : "ghost"}
            size="icon"
            title={t("account.manage")}
            onClick={() => setAccountPanelOpen((open) => !open)}
          >
            <SettingsIcon />
          </Button>
        </div>
      </aside>

      <button
        type="button"
        className="sidebar-resizer"
        aria-label={t("sidebar.resize")}
        title={t("sidebar.width", { width: sidebarWidth })}
        onPointerDown={beginSidebarResize}
        onKeyDown={resizeSidebarWithKeyboard}
      />

      <section className="flex min-h-0 min-w-0 flex-col overflow-hidden">
        {error && (
          <output className={`notice ${error === successMessage ? "notice-success" : "notice-error"}`}>
            {error === successMessage ? <CheckCircle2Icon /> : <AlertCircleIcon />}
            <span>{error}</span>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setError("")}
              aria-label={t("notice.close")}
            >
              <XIcon />
            </Button>
          </output>
        )}

        {working && (
          <div className="working-indicator">
            <LoaderCircleIcon className="animate-spin" />
            {working}
          </div>
        )}

        {!initialized ? (
          <div className="flex min-h-0 flex-1 items-center justify-center text-sm text-muted-foreground">
            <LoaderCircleIcon className="mr-2 size-4 animate-spin" />
            {t("loading.library")}
          </div>
        ) : !project ? (
          <div className="flex min-h-0 flex-1 items-center justify-center bg-muted/20 p-8">
            <div className="max-w-md text-center">
              <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <LibraryIcon className="size-6" />
              </div>
              <h1 className="text-lg font-semibold">{t("welcome.title")}</h1>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{t("welcome.description")}</p>
              <Button className="mt-5" onClick={() => void chooseProject()}>
                <FolderOpenIcon />
                {t("welcome.open")}
              </Button>
            </div>
          </div>
        ) : !currentDocument ? (
          <div className="flex min-h-0 flex-1 items-center justify-center text-sm text-muted-foreground">
            {t("document.select")}
          </div>
        ) : (
          <>
            <div className="app-drag flex h-12 shrink-0 items-center justify-between gap-4 border-b px-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate text-sm font-medium">{currentDocument.path}</span>
                  {currentDocument.publishable ? (
                    <Badge variant="secondary">{t("document.article")}</Badge>
                  ) : (
                    <Badge variant="outline">{t("document.shared")}</Badge>
                  )}
                  {dirty && <Badge variant="destructive">{t("document.unsaved")}</Badge>}
                </div>
              </div>
              <div className="app-no-drag flex shrink-0 items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title={t("document.openExternal")}
                  onClick={() => void openSource()}
                >
                  <ExternalLinkIcon />
                </Button>
                <Button
                  size="sm"
                  disabled={!dirty}
                  title={t("document.saveTitle")}
                  onClick={() => void saveMarkdown()}
                >
                  <SaveIcon />
                  {t("document.save")}
                </Button>
              </div>
            </div>

            <div className="workbench-grid min-h-0 flex-1 bg-border">
              <section className="editor-pane flex min-h-0 flex-col bg-background">
                <div className="flex h-10 shrink-0 items-center justify-between border-b px-3">
                  <span className="text-xs font-medium">Markdown</span>
                  <span className="text-[11px] text-muted-foreground">
                    {t("editor.characters", { count: markdown.length.toLocaleString(locale) })}
                  </span>
                </div>
                <Textarea
                  aria-label={t("editor.label")}
                  className="markdown-editor min-h-0 flex-1 resize-none rounded-none border-0 shadow-none focus-visible:border-0 focus-visible:ring-0"
                  value={markdown}
                  spellCheck={false}
                  onChange={(event) => setMarkdown(event.target.value)}
                />
              </section>

              <section className="preview-pane flex min-h-0 flex-col bg-background">
                <div className="flex h-10 shrink-0 items-center justify-between border-b px-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium">{t("preview.title")}</span>
                    {build && (
                      <span className="text-[11px] text-muted-foreground">{shortHash(build.buildHash)}</span>
                    )}
                  </div>
                  <div className="flex rounded-md bg-muted p-0.5">
                    <Button
                      variant={previewWidth === 360 ? "secondary" : "ghost"}
                      size="sm"
                      className="h-7"
                      title={t("preview.mobile")}
                      onClick={() => setPreviewWidth(360)}
                    >
                      <SmartphoneIcon />
                    </Button>
                    <Button
                      variant={previewWidth === 720 ? "secondary" : "ghost"}
                      size="sm"
                      className="h-7"
                      title={t("preview.desktop")}
                      onClick={() => setPreviewWidth(720)}
                    >
                      <MonitorIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7"
                      disabled={!article}
                      title={t("preview.rebuild")}
                      onClick={() => article && void runBuild(article.path)}
                    >
                      <RefreshCwIcon />
                    </Button>
                  </div>
                </div>
                <div className="preview-stage min-h-0 flex-1">
                  {build ? (
                    <iframe
                      title={t("preview.frame")}
                      sandbox=""
                      srcDoc={build.previewHtml}
                      style={{ width: previewWidth }}
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center px-8 text-center text-sm leading-6 text-muted-foreground">
                      {currentDocument.publishable ? t("preview.generating") : t("preview.shared")}
                    </div>
                  )}
                </div>
              </section>

              <div className="inspector-grid min-h-0 bg-muted/20 p-2">
                <Card className="min-h-0 overflow-hidden">
                  <CardHeader className="flex h-10 shrink-0 flex-row items-center justify-between py-0">
                    <CardTitle className="flex items-center gap-2 text-xs">
                      <AlertCircleIcon className="size-3.5 text-muted-foreground" />
                      {t("diagnostics.title")}
                    </CardTitle>
                    <Badge variant={build?.diagnostics.length ? "destructive" : "secondary"}>
                      {build?.diagnostics.length ?? 0}
                    </Badge>
                  </CardHeader>
                  <ScrollArea className="min-h-0 flex-1">
                    <CardContent className="space-y-2 p-2">
                      {build?.diagnostics.length ? (
                        build.diagnostics.map((item) => (
                          <div
                            className={`rounded-md border p-2 text-xs diagnostic-${item.severity}`}
                            key={JSON.stringify([item.code, item.message, item.location])}
                          >
                            <div className="font-medium">{item.code}</div>
                            <p className="mt-1 leading-4 text-muted-foreground">{item.message}</p>
                          </div>
                        ))
                      ) : (
                        <p className="p-1 text-xs text-muted-foreground">
                          {currentDocument.publishable ? t("diagnostics.none") : t("diagnostics.shared")}
                        </p>
                      )}
                    </CardContent>
                  </ScrollArea>
                </Card>

                <Card className="min-h-0 overflow-hidden">
                  <CardHeader className="flex h-10 shrink-0 flex-row items-center justify-between py-0">
                    <CardTitle className="flex items-center gap-2 text-xs">
                      <SendIcon className="size-3.5 text-muted-foreground" />
                      {t("delivery.title")}
                    </CardTitle>
                    <span className="text-[10px] text-muted-foreground">{t("delivery.neverPublish")}</span>
                  </CardHeader>
                  <CardContent className="space-y-2 p-2">
                    <div className="grid grid-cols-2 gap-1">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={!build || dirty}
                        onClick={() => void planDraft()}
                      >
                        {t("delivery.plan")}
                      </Button>
                      <Button
                        size="sm"
                        disabled={!plan || plan.buildHash !== build?.buildHash || dirty}
                        onClick={() => void pushDraft()}
                      >
                        {t("delivery.push")}
                      </Button>
                    </div>
                    {dirty && <p className="text-[11px] text-amber-700">{t("delivery.saveFirst")}</p>}
                    {plan && (
                      <p className="text-[11px] text-blue-700">
                        {plan.action === "create" ? t("delivery.create") : t("delivery.update")} ·{" "}
                        {t("delivery.upload", { count: plan.uploads })} ·{" "}
                        {t("delivery.reuse", { count: plan.reusedUploads })}
                      </p>
                    )}
                    {receipt && (
                      <p className="break-all text-[11px] text-emerald-700">
                        {receipt.action === "created" ? t("delivery.created") : t("delivery.updated")}{" "}
                        {receipt.mediaId}
                      </p>
                    )}
                  </CardContent>
                </Card>

                <Card className="min-h-0 overflow-hidden">
                  <CardHeader className="flex h-10 shrink-0 flex-row items-center justify-between py-0">
                    <CardTitle className="flex items-center gap-2 text-xs">
                      <HistoryIcon className="size-3.5 text-muted-foreground" />
                      {t("operations.title")}
                    </CardTitle>
                    <Badge variant="secondary">{operations.length}</Badge>
                  </CardHeader>
                  <ScrollArea className="min-h-0 flex-1">
                    <CardContent className="divide-y p-0">
                      {operations.slice(0, 8).map((item) => (
                        <div className="flex items-center gap-2 px-3 py-1.5" key={item.id}>
                          <span
                            className={`size-2 shrink-0 rounded-full operation-${item.status}`}
                            aria-label={operationStatusLabel(item.status, t)}
                          />
                          <div className="min-w-0">
                            <div className="truncate text-[11px] font-medium">
                              {operationTypeLabel(item.type, t)}
                            </div>
                            <div className="text-[10px] text-muted-foreground">
                              {new Date(item.startedAt).toLocaleString(locale)}
                            </div>
                          </div>
                        </div>
                      ))}
                      {!operations.length && (
                        <p className="px-3 py-2 text-xs text-muted-foreground">{t("operations.empty")}</p>
                      )}
                    </CardContent>
                  </ScrollArea>
                </Card>
              </div>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
