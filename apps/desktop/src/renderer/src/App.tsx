import type { DraftPushPlan, OperationRecord } from "@fafa/application";
import type { AccountConfig } from "@fafa/config";
import type { DraftReceipt } from "@fafa/domain";
import {
  ActivityIcon,
  AlertCircleIcon,
  CheckCircle2Icon,
  ChevronDownIcon,
  ExternalLinkIcon,
  FileTextIcon,
  FolderOpenIcon,
  HistoryIcon,
  LoaderCircleIcon,
  MonitorIcon,
  RefreshCwIcon,
  SendIcon,
  SettingsIcon,
  SmartphoneIcon,
  Trash2Icon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import type { DesktopBuild, ProjectSnapshot, RecentProject, SaveAccountInput } from "../../shared.js";

const emptyAccount: SaveAccountInput = { id: "", name: "", appId: "", appSecret: "", test: false };

function errorMessage(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

function shortHash(hash: string): string {
  return hash.slice(0, 10);
}

function projectName(path: string): string {
  const segments = path.split(/[\\/]/);
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const segment = segments[index];
    if (segment) return segment;
  }
  return path;
}

function applySnapshot(
  next: ProjectSnapshot,
  setters: {
    setProject: (project: ProjectSnapshot) => void;
    setAccounts: (accounts: AccountConfig[]) => void;
    setOperations: (operations: OperationRecord[]) => void;
    setSelectedAccount: (account: string) => void;
    setSelectedArticle: (article: string) => void;
  },
): void {
  setters.setProject(next);
  setters.setAccounts(next.accounts);
  setters.setOperations(next.operations);
  setters.setSelectedAccount(next.defaultAccount ?? "");
  setters.setSelectedArticle(next.articles[0]?.path ?? "");
}

export function App(): React.JSX.Element {
  const [project, setProject] = useState<ProjectSnapshot>();
  const [recentProjects, setRecentProjects] = useState<RecentProject[]>([]);
  const [accounts, setAccounts] = useState<AccountConfig[]>([]);
  const [selectedArticle, setSelectedArticle] = useState("");
  const [selectedAccount, setSelectedAccount] = useState("");
  const [build, setBuild] = useState<DesktopBuild>();
  const [plan, setPlan] = useState<DraftPushPlan>();
  const [receipt, setReceipt] = useState<DraftReceipt>();
  const [operations, setOperations] = useState<OperationRecord[]>([]);
  const [previewWidth, setPreviewWidth] = useState<360 | 720>(360);
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const [initialized, setInitialized] = useState(false);
  const [accountForm, setAccountForm] = useState<SaveAccountInput>(emptyAccount);
  const changeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const article = useMemo(
    () => project?.articles.find((candidate) => candidate.path === selectedArticle),
    [project, selectedArticle],
  );

  const openProjectPath = useCallback(async (path: string, automatic = false) => {
    setWorking(automatic ? "正在恢复上次项目…" : "正在打开项目…");
    setError("");
    try {
      const next = await window.fafa.openProject(path);
      applySnapshot(next, {
        setProject,
        setAccounts,
        setOperations,
        setSelectedAccount,
        setSelectedArticle,
      });
      setRecentProjects(await window.fafa.listRecentProjects());
    } catch (cause) {
      setRecentProjects(await window.fafa.forgetRecentProject(path));
      setError(automatic ? `无法自动打开上次项目 ${path}：${errorMessage(cause)}` : errorMessage(cause));
    } finally {
      setWorking("");
    }
  }, []);

  const refreshAccounts = useCallback(async () => {
    const next = await window.fafa.listAccounts();
    setAccounts(next.accounts);
    if (!selectedAccount && next.defaultAccount) setSelectedAccount(next.defaultAccount);
  }, [selectedAccount]);

  const runBuild = useCallback(async (articlePath: string, accountId: string) => {
    if (!articlePath) return;
    setWorking("正在重建预览…");
    setError("");
    try {
      const next = await window.fafa.build(articlePath, accountId || undefined);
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
      } catch (cause) {
        setError(errorMessage(cause));
      } finally {
        setInitialized(true);
      }
    })();
  }, [openProjectPath]);

  useEffect(() => {
    if (project && selectedArticle) void runBuild(selectedArticle, selectedAccount);
  }, [project, runBuild, selectedAccount, selectedArticle]);

  useEffect(() => {
    return window.fafa.onProjectChanged(() => {
      if (changeTimer.current) clearTimeout(changeTimer.current);
      changeTimer.current = setTimeout(async () => {
        try {
          const next = await window.fafa.refreshProject();
          setProject(next);
          setOperations(next.operations);
          if (selectedArticle) await runBuild(selectedArticle, selectedAccount);
        } catch (cause) {
          setError(errorMessage(cause));
        }
      }, 450);
    });
  }, [runBuild, selectedAccount, selectedArticle]);

  async function chooseProject(): Promise<void> {
    const path = await window.fafa.chooseProject();
    if (path) await openProjectPath(path);
  }

  async function planDraft(): Promise<void> {
    if (!selectedArticle) return;
    setWorking("正在执行无副作用预检…");
    setError("");
    try {
      setPlan(await window.fafa.planDraft(selectedArticle, selectedAccount || undefined));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setWorking("");
    }
  }

  async function pushDraft(): Promise<void> {
    if (!selectedArticle || !plan || plan.buildHash !== build?.buildHash) return;
    setWorking("正在推入公众号草稿箱…");
    setError("");
    try {
      const next = await window.fafa.pushDraft(selectedArticle, selectedAccount || undefined);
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
    setWorking("正在保存账号…");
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
    setWorking(`正在探测账号 ${id}…`);
    setError("");
    try {
      const result = await window.fafa.probeAccount(id);
      setReceipt(undefined);
      setError(result.ok ? `账号 ${id} 的 Token 与草稿接口可用（${result.checkedAt}）` : `账号 ${id} 不可用`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setWorking("");
    }
  }

  async function removeConfiguredAccount(id: string): Promise<void> {
    if (!window.confirm(`确定移除账号 ${id} 及其配置文件凭据吗？`)) return;
    setWorking(`正在移除账号 ${id}…`);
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
    if (!selectedArticle) return;
    try {
      await window.fafa.openSource(selectedArticle);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  return (
    <main className="flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground">
      <header className="app-drag flex h-14 shrink-0 items-center justify-between border-b bg-background px-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <SendIcon className="size-4" />
          </div>
          <div className="flex shrink-0 items-baseline gap-2">
            <strong className="text-sm font-semibold">FaFa</strong>
            <span className="text-xs text-muted-foreground">公众号内容工作台</span>
          </div>
          {project && (
            <>
              <Separator orientation="vertical" className="mx-1 h-5" />
              <span className="max-w-[36vw] truncate text-xs text-muted-foreground" title={project.root}>
                {project.root}
              </span>
            </>
          )}
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="app-no-drag max-w-64">
              <FolderOpenIcon />
              <span className="truncate">{project ? projectName(project.root) : "打开项目"}</span>
              <ChevronDownIcon className="opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-96">
            <DropdownMenuLabel>最近打开</DropdownMenuLabel>
            {recentProjects.map((item) => (
              <DropdownMenuItem
                key={item.path}
                className="flex-col items-start gap-0.5 py-2"
                onSelect={() => void openProjectPath(item.path)}
              >
                <span className="font-medium">{projectName(item.path)}</span>
                <span className="max-w-full truncate text-xs text-muted-foreground">{item.path}</span>
              </DropdownMenuItem>
            ))}
            {!recentProjects.length && (
              <div className="px-2 py-3 text-sm text-muted-foreground">尚无最近项目</div>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void chooseProject()}>
              <FolderOpenIcon />
              选择其他项目…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {error && (
        <output className={`notice ${error.startsWith("账号 ") ? "notice-success" : "notice-error"}`}>
          {error.startsWith("账号 ") ? <CheckCircle2Icon /> : <AlertCircleIcon />}
          <span>{error}</span>
          <Button variant="ghost" size="icon-sm" onClick={() => setError("")} aria-label="关闭提示">
            ×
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
          正在载入工作区
        </div>
      ) : !project ? (
        <section className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-8">
          <Card className="w-full max-w-xl">
            <CardHeader className="items-center border-0 pb-0 text-center">
              <div className="mb-2 flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <FileTextIcon className="size-6" />
              </div>
              <CardTitle className="text-xl">打开 FaFa 项目</CardTitle>
              <p className="max-w-md text-sm leading-6 text-muted-foreground">
                选择包含 fafa.config.yaml 的目录。文章、图片与平台稿始终保存在本地项目中。
              </p>
            </CardHeader>
            <CardContent className="space-y-4 pt-5">
              <Button className="w-full" onClick={() => void chooseProject()}>
                <FolderOpenIcon />
                选择项目目录
              </Button>
              {recentProjects.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-medium text-muted-foreground">最近打开</div>
                  {recentProjects.slice(0, 5).map((item) => (
                    <Button
                      key={item.path}
                      variant="outline"
                      className="h-auto w-full justify-start px-3 py-2 text-left"
                      onClick={() => void openProjectPath(item.path)}
                    >
                      <FolderOpenIcon className="shrink-0" />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{projectName(item.path)}</span>
                        <span className="block truncate text-xs font-normal text-muted-foreground">
                          {item.path}
                        </span>
                      </span>
                    </Button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </section>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[252px_minmax(0,1fr)] overflow-hidden">
          <aside className="flex min-h-0 flex-col border-r bg-muted/30">
            <div className="flex h-11 shrink-0 items-center justify-between px-3">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                文章
              </span>
              <Badge variant="secondary">{project.articles.length}</Badge>
            </div>
            <Separator />
            <ScrollArea className="min-h-0 flex-1">
              <nav className="space-y-1 p-2">
                {project.articles.map((item) => (
                  <Button
                    key={item.id}
                    variant={selectedArticle === item.path ? "secondary" : "ghost"}
                    className="h-auto w-full justify-start px-3 py-2 text-left"
                    onClick={() => setSelectedArticle(item.path)}
                  >
                    <FileTextIcon className="shrink-0 self-start text-muted-foreground" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{item.name}</span>
                      <span className="mt-0.5 block truncate text-xs font-normal text-muted-foreground">
                        {item.path}
                      </span>
                    </span>
                  </Button>
                ))}
              </nav>

              <Separator className="my-2" />
              <details className="account-panel group px-2 pb-3">
                <summary className="flex cursor-pointer list-none items-center justify-between rounded-md px-3 py-2 text-xs font-semibold text-muted-foreground hover:bg-accent">
                  <span className="flex items-center gap-2">
                    <SettingsIcon className="size-4" />
                    公众号账号
                  </span>
                  <Badge variant="secondary">{accounts.length}</Badge>
                </summary>
                <div className="space-y-3 px-1 pt-2">
                  {accounts.map((item) => (
                    <div className="rounded-md border bg-background p-2" key={item.id}>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium">{item.name}</div>
                        <div className="truncate text-[11px] text-muted-foreground">
                          {item.id} · {item.appId}
                        </div>
                      </div>
                      <div className="mt-2 flex gap-1">
                        <Button variant="ghost" size="sm" onClick={() => void probeAccount(item.id)}>
                          <ActivityIcon />
                          探测
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => void removeConfiguredAccount(item.id)}
                        >
                          <Trash2Icon />
                          移除
                        </Button>
                      </div>
                    </div>
                  ))}
                  <div className="space-y-2 rounded-md border bg-background p-2">
                    <Input
                      className="h-8 text-xs"
                      placeholder="账号 ID"
                      value={accountForm.id}
                      onChange={(event) => setAccountForm({ ...accountForm, id: event.target.value })}
                    />
                    <Input
                      className="h-8 text-xs"
                      placeholder="显示名称"
                      value={accountForm.name}
                      onChange={(event) => setAccountForm({ ...accountForm, name: event.target.value })}
                    />
                    <Input
                      className="h-8 text-xs"
                      placeholder="微信 AppID"
                      value={accountForm.appId}
                      onChange={(event) => setAccountForm({ ...accountForm, appId: event.target.value })}
                    />
                    <Input
                      className="h-8 text-xs"
                      type="password"
                      placeholder="AppSecret（保存到本地）"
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
                      测试账号
                    </label>
                    <Button
                      size="sm"
                      className="w-full"
                      disabled={
                        !accountForm.id || !accountForm.name || !accountForm.appId || !accountForm.appSecret
                      }
                      onClick={() => void saveAccount()}
                    >
                      保存账号
                    </Button>
                  </div>
                </div>
              </details>
            </ScrollArea>
          </aside>

          <section className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-muted/20">
            <div className="flex min-h-20 shrink-0 items-center justify-between gap-4 border-b bg-background px-5 py-3">
              <div className="min-w-0">
                <div className="mb-1 flex items-center gap-2">
                  <Badge variant="outline">{article?.id ?? "ARTICLE"}</Badge>
                  {build && (
                    <span className="text-xs text-muted-foreground">构建 {shortHash(build.buildHash)}</span>
                  )}
                </div>
                <h1 className="truncate text-lg font-semibold">
                  {build?.title ?? article?.name ?? "选择文章"}
                </h1>
                <p className="truncate text-xs text-muted-foreground">{build?.sourcePath ?? article?.path}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Select
                  value={selectedAccount || "__auto"}
                  onValueChange={(value) => setSelectedAccount(value === "__auto" ? "" : value)}
                >
                  <SelectTrigger className="w-44">
                    <SelectValue placeholder="选择账号" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__auto">自动选择平台稿</SelectItem>
                    {accounts.map((item) => (
                      <SelectItem value={item.id} key={item.id}>
                        {item.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!selectedArticle}
                  onClick={() => void openSource()}
                >
                  <ExternalLinkIcon />
                  打开源文稿
                </Button>
                <Button
                  variant="outline"
                  size="icon-sm"
                  title="重新构建"
                  disabled={!selectedArticle}
                  onClick={() => void runBuild(selectedArticle, selectedAccount)}
                >
                  <RefreshCwIcon />
                </Button>
              </div>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-[minmax(480px,1fr)_300px] gap-3 overflow-hidden p-3">
              <Card className="min-h-0 overflow-hidden">
                <CardHeader className="flex h-12 shrink-0 flex-row items-center justify-between py-0">
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-sm">本地预览</CardTitle>
                    <span className="text-xs text-muted-foreground">微信兼容 HTML</span>
                  </div>
                  <div className="flex rounded-md bg-muted p-0.5">
                    <Button
                      variant={previewWidth === 360 ? "secondary" : "ghost"}
                      size="sm"
                      className="h-7"
                      onClick={() => setPreviewWidth(360)}
                    >
                      <SmartphoneIcon />
                      手机
                    </Button>
                    <Button
                      variant={previewWidth === 720 ? "secondary" : "ghost"}
                      size="sm"
                      className="h-7"
                      onClick={() => setPreviewWidth(720)}
                    >
                      <MonitorIcon />
                      宽屏
                    </Button>
                  </div>
                </CardHeader>
                <div className="preview-stage min-h-0 flex-1">
                  {build ? (
                    <iframe
                      title="微信文章预览"
                      sandbox=""
                      srcDoc={build.previewHtml}
                      style={{ width: previewWidth }}
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                      选择文章后生成预览
                    </div>
                  )}
                </div>
              </Card>

              <ScrollArea className="min-h-0">
                <aside className="space-y-3 pr-2">
                  <Card>
                    <CardHeader className="flex flex-row items-center justify-between">
                      <CardTitle className="flex items-center gap-2 text-sm">
                        <AlertCircleIcon className="size-4 text-muted-foreground" />
                        构建问题
                      </CardTitle>
                      <Badge variant={build?.diagnostics.length ? "destructive" : "secondary"}>
                        {build?.diagnostics.length ?? 0}
                      </Badge>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {build?.diagnostics.length ? (
                        build.diagnostics.map((item) => (
                          <div
                            className={`rounded-md border p-2 text-xs diagnostic-${item.severity}`}
                            key={JSON.stringify([item.code, item.message, item.location])}
                          >
                            <div className="font-medium">{item.code}</div>
                            <p className="mt-1 leading-5 text-muted-foreground">{item.message}</p>
                          </div>
                        ))
                      ) : (
                        <p className="text-xs text-muted-foreground">当前构建没有发现问题。</p>
                      )}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center justify-between text-sm">
                        <span className="flex items-center gap-2">
                          <SendIcon className="size-4 text-muted-foreground" />
                          草稿交付
                        </span>
                        <span className="text-xs font-normal text-muted-foreground">不会正式发布</span>
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <Button
                        variant="outline"
                        className="w-full"
                        disabled={!build}
                        onClick={() => void planDraft()}
                      >
                        1. 无副作用预检
                      </Button>
                      {plan && (
                        <div className="rounded-md border border-blue-200 bg-blue-50 p-2 text-xs text-blue-900">
                          <div className="font-medium">
                            {plan.action === "create" ? "将新建草稿" : "将更新已有草稿"}
                          </div>
                          <div className="mt-1 text-blue-700">
                            上传 {plan.uploads} · 复用 {plan.reusedUploads}
                          </div>
                        </div>
                      )}
                      <Button
                        className="w-full"
                        disabled={!plan || plan.buildHash !== build?.buildHash}
                        onClick={() => void pushDraft()}
                      >
                        2. 确认推入草稿箱
                      </Button>
                      {receipt && (
                        <p className="break-all text-xs text-emerald-700">
                          {receipt.action === "created" ? "已创建" : "已更新"}草稿 {receipt.mediaId}
                        </p>
                      )}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="flex flex-row items-center justify-between">
                      <CardTitle className="flex items-center gap-2 text-sm">
                        <HistoryIcon className="size-4 text-muted-foreground" />
                        最近操作
                      </CardTitle>
                      <Badge variant="secondary">{operations.length}</Badge>
                    </CardHeader>
                    <CardContent className="divide-y p-0">
                      {operations.slice(0, 8).map((item) => (
                        <div className="flex items-center gap-2 px-4 py-2" key={item.id}>
                          <span
                            className={`size-2 shrink-0 rounded-full operation-${item.status}`}
                            aria-label={item.status}
                          />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium">{item.type}</div>
                            <div className="text-[11px] text-muted-foreground">
                              {new Date(item.startedAt).toLocaleString()}
                            </div>
                          </div>
                        </div>
                      ))}
                      {!operations.length && (
                        <p className="px-4 py-3 text-xs text-muted-foreground">暂无远端操作。</p>
                      )}
                    </CardContent>
                  </Card>
                </aside>
              </ScrollArea>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
