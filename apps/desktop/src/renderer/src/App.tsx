import type { DraftPushPlan, OperationRecord } from "@fafa/application";
import type { AccountConfig } from "@fafa/config";
import type { DraftReceipt } from "@fafa/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DesktopBuild, ProjectSnapshot, SaveAccountInput } from "../../shared.js";

const emptyAccount: SaveAccountInput = { id: "", name: "", appId: "", secret: "", test: false };

function errorMessage(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

function shortHash(hash: string): string {
  return hash.slice(0, 10);
}

export function App(): React.JSX.Element {
  const [project, setProject] = useState<ProjectSnapshot>();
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
  const [accountForm, setAccountForm] = useState<SaveAccountInput>(emptyAccount);
  const changeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const article = useMemo(
    () => project?.articles.find((candidate) => candidate.path === selectedArticle),
    [project, selectedArticle],
  );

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
    if (!path) return;
    setWorking("正在打开项目…");
    setError("");
    try {
      const next = await window.fafa.openProject(path);
      setProject(next);
      setAccounts(next.accounts);
      setOperations(next.operations);
      setSelectedAccount(next.defaultAccount ?? "");
      setSelectedArticle(next.articles[0]?.path ?? "");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setWorking("");
    }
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
      await window.fafa.saveAccount({
        ...accountForm,
        ...(accountForm.secret ? { secret: accountForm.secret } : {}),
      });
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
    if (!window.confirm(`确定移除账号 ${id} 及其 Keychain 凭据吗？`)) return;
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
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">发</span>
          <div>
            <strong>发发</strong>
            <small>Local content → WeChat draft</small>
          </div>
        </div>
        <div className="project-switcher">
          <span>{project?.root ?? "尚未选择项目"}</span>
          <button type="button" className="secondary" onClick={() => void chooseProject()}>
            选择项目
          </button>
        </div>
      </header>

      {error && <div className={error.startsWith("账号 ") ? "notice success" : "notice error"}>{error}</div>}
      {working && (
        <div className="working">
          <span />
          {working}
        </div>
      )}

      {!project ? (
        <section className="empty-state">
          <span className="empty-icon">稿</span>
          <h1>从本地文稿开始</h1>
          <p>选择包含 fafa.config.yaml 的目录。文章、图片与平台稿始终留在你的项目里。</p>
          <button type="button" onClick={() => void chooseProject()}>
            打开 Fafa 项目
          </button>
        </section>
      ) : (
        <div className="workspace">
          <aside className="sidebar">
            <div className="panel-heading">
              <span>文章</span>
              <b>{project.articles.length}</b>
            </div>
            <nav className="article-list">
              {project.articles.map((item) => (
                <button
                  type="button"
                  className={selectedArticle === item.path ? "article active" : "article"}
                  key={item.id}
                  onClick={() => setSelectedArticle(item.path)}
                >
                  <strong>{item.name}</strong>
                  <small>{item.path}</small>
                </button>
              ))}
            </nav>

            <details className="account-panel">
              <summary>
                公众号账号 <span>{accounts.length}</span>
              </summary>
              <div className="account-list">
                {accounts.map((item) => (
                  <div className="account-row" key={item.id}>
                    <div>
                      <strong>{item.name}</strong>
                      <small>
                        {item.id} · {item.appId}
                      </small>
                    </div>
                    <div className="account-actions">
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => void probeAccount(item.id)}
                      >
                        探针
                      </button>
                      <button
                        type="button"
                        className="text-button danger"
                        onClick={() => void removeConfiguredAccount(item.id)}
                      >
                        移除
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="account-form">
                <input
                  placeholder="账号 ID"
                  value={accountForm.id}
                  onChange={(event) => setAccountForm({ ...accountForm, id: event.target.value })}
                />
                <input
                  placeholder="显示名称"
                  value={accountForm.name}
                  onChange={(event) => setAccountForm({ ...accountForm, name: event.target.value })}
                />
                <input
                  placeholder="微信 AppID"
                  value={accountForm.appId}
                  onChange={(event) => setAccountForm({ ...accountForm, appId: event.target.value })}
                />
                <input
                  type="password"
                  placeholder="AppSecret（只写入 Keychain）"
                  value={accountForm.secret ?? ""}
                  onChange={(event) => setAccountForm({ ...accountForm, secret: event.target.value })}
                />
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={accountForm.test}
                    onChange={(event) => setAccountForm({ ...accountForm, test: event.target.checked })}
                  />
                  测试账号
                </label>
                <button
                  type="button"
                  disabled={!accountForm.id || !accountForm.name || !accountForm.appId}
                  onClick={() => void saveAccount()}
                >
                  保存账号
                </button>
              </div>
            </details>
          </aside>

          <section className="content">
            <div className="article-toolbar">
              <div>
                <p className="eyebrow">{article?.id ?? "ARTICLE"}</p>
                <h1>{build?.title ?? article?.name ?? "选择文章"}</h1>
                <p>{build?.sourcePath ?? article?.path}</p>
              </div>
              <div className="toolbar-actions">
                <select value={selectedAccount} onChange={(event) => setSelectedAccount(event.target.value)}>
                  <option value="">自动选择平台稿</option>
                  {accounts.map((item) => (
                    <option value={item.id} key={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="secondary"
                  disabled={!selectedArticle}
                  onClick={() => void openSource()}
                >
                  打开源文稿
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={!selectedArticle}
                  onClick={() => void runBuild(selectedArticle, selectedAccount)}
                >
                  重建
                </button>
              </div>
            </div>

            <div className="main-grid">
              <section className="preview-panel card">
                <div className="card-title">
                  <div>
                    <span>本地预览</span>
                    {build && <small>构建 {shortHash(build.buildHash)}</small>}
                  </div>
                  <div className="segmented">
                    <button
                      type="button"
                      className={previewWidth === 360 ? "active" : ""}
                      onClick={() => setPreviewWidth(360)}
                    >
                      手机
                    </button>
                    <button
                      type="button"
                      className={previewWidth === 720 ? "active" : ""}
                      onClick={() => setPreviewWidth(720)}
                    >
                      宽屏
                    </button>
                  </div>
                </div>
                <div className="preview-stage">
                  {build ? (
                    <iframe
                      title="微信文章预览"
                      sandbox=""
                      srcDoc={build.previewHtml}
                      style={{ width: previewWidth }}
                    />
                  ) : (
                    <p>选择文章后生成预览</p>
                  )}
                </div>
              </section>

              <aside className="inspector">
                <section className="card diagnostics">
                  <div className="card-title">
                    <span>问题</span>
                    <b>{build?.diagnostics.length ?? 0}</b>
                  </div>
                  {build?.diagnostics.length ? (
                    build.diagnostics.map((item) => (
                      <div
                        className={`diagnostic ${item.severity}`}
                        key={JSON.stringify([item.code, item.message, item.location])}
                      >
                        <strong>{item.code}</strong>
                        <p>{item.message}</p>
                      </div>
                    ))
                  ) : (
                    <p className="muted">当前构建没有发现问题。</p>
                  )}
                </section>

                <section className="card delivery">
                  <div className="card-title">
                    <span>草稿交付</span>
                    <small>不会正式发布</small>
                  </div>
                  <button
                    type="button"
                    className="secondary full"
                    disabled={!build}
                    onClick={() => void planDraft()}
                  >
                    1. 无副作用预检
                  </button>
                  {plan && (
                    <div className="plan">
                      <strong>{plan.action === "create" ? "将新建草稿" : "将更新已有草稿"}</strong>
                      <span>
                        上传 {plan.uploads} · 复用 {plan.reusedUploads}
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    className="full"
                    disabled={!plan || plan.buildHash !== build?.buildHash}
                    onClick={() => void pushDraft()}
                  >
                    2. 确认推入草稿箱
                  </button>
                  {receipt && (
                    <p className="receipt">
                      {receipt.action === "created" ? "已创建" : "已更新"}草稿 {receipt.mediaId}
                    </p>
                  )}
                </section>

                <section className="card operations">
                  <div className="card-title">
                    <span>最近操作</span>
                    <b>{operations.length}</b>
                  </div>
                  {operations.slice(0, 8).map((item) => (
                    <div className="operation" key={item.id}>
                      <span className={item.status} />
                      <div>
                        <strong>{item.type}</strong>
                        <small>{new Date(item.startedAt).toLocaleString()}</small>
                      </div>
                    </div>
                  ))}
                  {!operations.length && <p className="muted">暂无远端操作。</p>}
                </section>
              </aside>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
