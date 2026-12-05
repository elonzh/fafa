import type { SupportedLocale } from "@fafa/i18n";
import { useEffect, useState } from "react";
import { api } from "../api";
import type { WebTranslator } from "../i18n";
import type {
  AccountSummary,
  CheckData,
  DraftPlanData,
  ExportAppearance,
  ExportFormat,
  LibrarySnapshot,
  PresetsData,
  PreviewData,
} from "../types";

interface InspectorDrawerProps {
  t: WebTranslator;
  locale: SupportedLocale;
  snapshot: LibrarySnapshot;
  preview: PreviewData | null;
  presets: PresetsData;
  accounts: { defaultAccount: string | null; items: AccountSummary[] };
  appearance: ExportAppearance;
  onPreviewUpdated: (preview: PreviewData) => void;
  onSnapshotUpdated: (snapshot: LibrarySnapshot) => void;
  onToast: (tone: "success" | "danger" | "neutral", text: string) => void;
}

function triggerBrowserDownload(filename: string, mimeType: string, base64: string): void {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  const blob = new Blob([bytes], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export function InspectorDrawer({
  t,
  locale,
  snapshot,
  preview,
  presets,
  accounts,
  appearance,
  onPreviewUpdated,
  onSnapshotUpdated,
  onToast,
}: InspectorDrawerProps) {
  const [busy, setBusy] = useState(false);
  const [customTheme, setCustomTheme] = useState("");
  const [checkResult, setCheckResult] = useState<CheckData | null>(null);
  const [exportFormat, setExportFormat] = useState<ExportFormat>("html");
  const [saveToDisk, setSaveToDisk] = useState(false);
  const [missingBrowserMsg, setMissingBrowserMsg] = useState<string | null>(null);
  const [browserReadyRetry, setBrowserReadyRetry] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState<string>(
    accounts.defaultAccount ?? accounts.items[0]?.id ?? "",
  );
  const [draftPlan, setDraftPlan] = useState<DraftPlanData | null>(null);
  const [defaultsOpen, setDefaultsOpen] = useState(false);

  useEffect(() => {
    setCheckResult(null);
    setDraftPlan(null);
    setMissingBrowserMsg(null);
    setBrowserReadyRetry(false);
    setCustomTheme("");
  }, [snapshot.library.id, preview?.articlePath]);

  useEffect(() => {
    if (!selectedAccountId || !accounts.items.some((item) => item.id === selectedAccountId)) {
      setSelectedAccountId(accounts.defaultAccount ?? accounts.items[0]?.id ?? "");
    }
  }, [accounts, selectedAccountId]);

  const effectiveTheme = preview?.theme.reference ?? snapshot.project.theme;
  const effectiveCodeTheme = preview?.codeTheme.id ?? snapshot.project.codeTheme;
  const effectiveCaption = preview?.imageCaption ?? snapshot.project.imageCaption;

  const themeOptions = presets.themes.some((item) => item.id === effectiveTheme)
    ? presets.themes
    : [{ id: effectiveTheme, name: effectiveTheme }, ...presets.themes];

  async function handleArticleOption(field: "theme" | "codeTheme" | "imageCaption", value: string | null) {
    if (!preview) return;
    setBusy(true);
    try {
      const updated = await api.setArticleOption(snapshot.library.id, {
        articlePath: preview.articlePath,
        field,
        value,
        locale,
      });
      setDraftPlan(null);
      onPreviewUpdated(updated);
    } catch (err) {
      onToast("danger", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleProjectDefault(patch: { theme?: string; codeTheme?: string; imageCaption?: string }) {
    setBusy(true);
    try {
      const updated = await api.setProjectDefaults(snapshot.library.id, { ...patch, locale });
      onSnapshotUpdated(updated);
      setDraftPlan(null);
    } catch (err) {
      onToast("danger", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleCheck() {
    if (!preview) return;
    setBusy(true);
    try {
      const result = await api.checkArticle(snapshot.library.id, preview.articlePath);
      setCheckResult(result);
      onToast(
        result.ok ? "success" : "danger",
        result.ok
          ? t("inspector.checkPassed", { warnings: result.warningCount })
          : t("inspector.checkFailed", { errors: result.errorCount, warnings: result.warningCount }),
      );
    } catch (err) {
      onToast("danger", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleExport() {
    if (!preview) return;
    setBusy(true);
    setMissingBrowserMsg(null);
    setBrowserReadyRetry(false);
    try {
      const result = await api.exportArticle(snapshot.library.id, {
        articlePath: preview.articlePath,
        format: exportFormat,
        appearance,
        saveToDisk,
      });
      if (result.status === "missingBrowser") {
        setMissingBrowserMsg(result.errorMessage ?? t("export.missingBrowser"));
        return;
      }
      if (result.contentBase64 && result.filename && result.mimeType) {
        triggerBrowserDownload(result.filename, result.mimeType, result.contentBase64);
      }
      onToast(
        "success",
        result.outputPath
          ? t("export.succeededDisk", { path: result.outputPath })
          : t("export.succeeded", { filename: result.filename ?? "" }),
      );
    } catch (err) {
      onToast("danger", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleInstallBrowser() {
    setBusy(true);
    try {
      const installed = await api.installBrowser();
      setMissingBrowserMsg(null);
      setBrowserReadyRetry(true);
      onToast("success", t("export.browserInstalled", { source: installed.browser.source }));
    } catch (err) {
      onToast("danger", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handlePlanDraft() {
    if (!preview) return;
    setBusy(true);
    try {
      const plan = await api.planDraft(snapshot.library.id, {
        articlePath: preview.articlePath,
        ...(selectedAccountId ? { accountId: selectedAccountId } : {}),
      });
      setDraftPlan(plan);
    } catch (err) {
      onToast("danger", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmPush() {
    if (!draftPlan) return;
    setBusy(true);
    try {
      const receipt = await api.pushDraft(snapshot.library.id, {
        articlePath: draftPlan.articlePath,
        accountId: draftPlan.accountId,
        expectedBuildHash: draftPlan.buildHash,
        confirmed: true,
      });
      setDraftPlan(null);
      onToast(
        "success",
        t("draft.pushSucceeded", {
          action: receipt.action === "created" ? t("draft.actionCreated") : t("draft.actionUpdated"),
          mediaId: receipt.mediaId,
        }),
      );
    } catch (err) {
      onToast("danger", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const diagnostics = checkResult?.diagnostics ?? preview?.diagnostics ?? [];

  return (
    <aside className="inspector" aria-label={t("nav.inspector")}>
      {preview ? (
        <>
          <section className="inspector-section">
            <div className="section-head">
              <h3>{t("inspector.overrides")}</h3>
            </div>
            <p className="hint-text">{t("inspector.overridesHint")}</p>

            <div className="field">
              <div className="field-label-row">
                <span>{t("inspector.theme")}</span>
                <div className="inline-actions">
                  <span className={`pill ${preview.overrides.theme ? "pill-accent" : ""}`}>
                    {preview.overrides.theme ? t("inspector.overridden") : t("inspector.inherited")}
                  </span>
                  {preview.overrides.theme ? (
                    <button
                      type="button"
                      className="btn-link"
                      disabled={busy}
                      onClick={() => void handleArticleOption("theme", null)}
                    >
                      {t("inspector.resetDefault")}
                    </button>
                  ) : null}
                </div>
              </div>
              <select
                className="select"
                aria-label={t("inspector.theme")}
                value={effectiveTheme}
                disabled={busy}
                onChange={(e) => void handleArticleOption("theme", e.target.value)}
              >
                {themeOptions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
              <form
                className="inline-input-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (customTheme.trim()) {
                    void handleArticleOption("theme", customTheme.trim());
                    setCustomTheme("");
                  }
                }}
              >
                <input
                  className="input input-sm"
                  value={customTheme}
                  disabled={busy}
                  placeholder={t("inspector.customThemePlaceholder")}
                  onChange={(e) => setCustomTheme(e.target.value)}
                />
                <button type="submit" className="btn btn-sm" disabled={busy || !customTheme.trim()}>
                  {t("inspector.applyCustomTheme")}
                </button>
              </form>
            </div>

            <div className="field">
              <div className="field-label-row">
                <span>{t("inspector.codeTheme")}</span>
                <div className="inline-actions">
                  <span className={`pill ${preview.overrides.codeTheme ? "pill-accent" : ""}`}>
                    {preview.overrides.codeTheme ? t("inspector.overridden") : t("inspector.inherited")}
                  </span>
                  {preview.overrides.codeTheme ? (
                    <button
                      type="button"
                      className="btn-link"
                      disabled={busy}
                      onClick={() => void handleArticleOption("codeTheme", null)}
                    >
                      {t("inspector.resetDefault")}
                    </button>
                  ) : null}
                </div>
              </div>
              <select
                className="select"
                aria-label={t("inspector.codeTheme")}
                value={effectiveCodeTheme}
                disabled={busy}
                onChange={(e) => void handleArticleOption("codeTheme", e.target.value)}
              >
                {presets.codeThemes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <div className="field-label-row">
                <span>{t("inspector.imageCaption")}</span>
                <div className="inline-actions">
                  <span className={`pill ${preview.overrides.imageCaption ? "pill-accent" : ""}`}>
                    {preview.overrides.imageCaption ? t("inspector.overridden") : t("inspector.inherited")}
                  </span>
                  {preview.overrides.imageCaption ? (
                    <button
                      type="button"
                      className="btn-link"
                      disabled={busy}
                      onClick={() => void handleArticleOption("imageCaption", null)}
                    >
                      {t("inspector.resetDefault")}
                    </button>
                  ) : null}
                </div>
              </div>
              <select
                className="select"
                aria-label={t("inspector.imageCaption")}
                value={effectiveCaption}
                disabled={busy}
                onChange={(e) => void handleArticleOption("imageCaption", e.target.value)}
              >
                {presets.imageCaptions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
          </section>

          <section className="inspector-section">
            <div className="section-head">
              <h3>{t("inspector.diagnostics")}</h3>
              <button type="button" className="btn btn-xs" disabled={busy} onClick={() => void handleCheck()}>
                {t("inspector.checkNow")}
              </button>
            </div>
            {diagnostics.length === 0 ? (
              <div className="hint-text">{t("inspector.noDiagnostics")}</div>
            ) : (
              <ul className="diag-list">
                {diagnostics.map((item) => (
                  <li
                    key={`${item.code}-${item.line ?? 0}-${item.severity}-${item.message}`}
                    className={`diag-item diag-${item.severity}`}
                  >
                    <code>
                      {item.line !== undefined ? `L${item.line} ` : ""}[{item.code}]
                    </code>{" "}
                    {item.message}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="inspector-section">
            <div className="section-head">
              <h3>{t("export.title")}</h3>
            </div>
            <label className="field">
              <span>{t("export.format")}</span>
              <select
                className="select"
                value={exportFormat}
                disabled={busy}
                onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
              >
                <option value="html">{t("export.formatHtml")}</option>
                <option value="pdf">{t("export.formatPdf")}</option>
                <option value="png">{t("export.formatPng")}</option>
              </select>
            </label>
            <div className="hint-text">
              {t("export.appearanceHint", {
                appearance: appearance === "night" ? t("preview.night") : t("preview.day"),
              })}
            </div>
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={saveToDisk}
                disabled={busy}
                onChange={(e) => setSaveToDisk(e.target.checked)}
              />
              <span>{t("export.saveToDisk")}</span>
            </label>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void handleExport()}>
              {browserReadyRetry ? t("export.retry") : t("export.run")}
            </button>
            {missingBrowserMsg ? (
              <div className="alert alert-warning stack-xs">
                <div>{missingBrowserMsg}</div>
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  disabled={busy}
                  onClick={() => void handleInstallBrowser()}
                >
                  {t("export.installBrowser")}
                </button>
              </div>
            ) : null}
          </section>

          <section className="inspector-section">
            <div className="section-head">
              <h3>{t("draft.title")}</h3>
            </div>
            <p className="hint-text">{t("draft.boundary")}</p>
            {accounts.items.length === 0 ? (
              <div className="alert alert-warning">{t("draft.noAccount")}</div>
            ) : (
              <>
                <label className="field">
                  <span>{t("draft.account")}</span>
                  <select
                    className="select"
                    value={selectedAccountId}
                    disabled={busy}
                    onChange={(e) => {
                      setSelectedAccountId(e.target.value);
                      setDraftPlan(null);
                    }}
                  >
                    {accounts.items.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name} ({account.test ? t("accounts.test") : t("accounts.production")})
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busy}
                  onClick={() => void handlePlanDraft()}
                >
                  {t("draft.plan")}
                </button>
                {draftPlan ? (
                  <div className="confirm-card stack-xs">
                    <strong>{t("draft.confirmTitle")}</strong>
                    <p>
                      {t("draft.confirmBody", {
                        account: draftPlan.accountName,
                        action: draftPlan.action === "create" ? t("draft.create") : t("draft.update"),
                        hash: draftPlan.buildHash.slice(0, 10),
                        uploads: draftPlan.uploads,
                        reused: draftPlan.reusedUploads,
                      })}
                    </p>
                    <div className="inline-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busy}
                        onClick={() => void handleConfirmPush()}
                      >
                        {t("draft.confirmPush")}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busy}
                        onClick={() => setDraftPlan(null)}
                      >
                        {t("draft.cancel")}
                      </button>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </section>
        </>
      ) : null}

      <section className="inspector-section">
        <button
          type="button"
          className="collapsible-trigger"
          aria-expanded={defaultsOpen}
          onClick={() => setDefaultsOpen((prev) => !prev)}
        >
          <span>{t("library.defaults")}</span>
          <span>{defaultsOpen ? "▾" : "▸"}</span>
        </button>
        {defaultsOpen ? (
          <div className="stack-sm">
            <label className="field">
              <span>{t("library.defaultTheme")}</span>
              <select
                className="select"
                value={snapshot.project.theme}
                disabled={busy}
                onChange={(e) => void handleProjectDefault({ theme: e.target.value })}
              >
                {presets.themes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t("library.defaultCodeTheme")}</span>
              <select
                className="select"
                value={snapshot.project.codeTheme}
                disabled={busy}
                onChange={(e) => void handleProjectDefault({ codeTheme: e.target.value })}
              >
                {presets.codeThemes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t("library.defaultImageCaption")}</span>
              <select
                className="select"
                value={snapshot.project.imageCaption}
                disabled={busy}
                onChange={(e) => void handleProjectDefault({ imageCaption: e.target.value })}
              >
                {presets.imageCaptions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}
      </section>
    </aside>
  );
}
