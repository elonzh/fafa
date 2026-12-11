import type { SupportedLocale } from "@fafa/i18n";
import {
  CheckCircle2,
  Download,
  Palette,
  RotateCcw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/api";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { StatusDot } from "@/components/ui/status-dot";
import { Switch } from "@/components/ui/switch";
import { UnderlineTabs } from "@/components/ui/tabs";
import type { WebTranslator } from "@/i18n";
import { cn } from "@/lib/utils";
import type {
  AccountSummary,
  CheckData,
  DraftPlanData,
  ExportAppearance,
  ExportFormat,
  LibrarySnapshot,
  PresetsData,
  PreviewData,
} from "@/types";

export type InspectorTab = "style" | "deliver";

interface InspectorDrawerProps {
  t: WebTranslator;
  locale: SupportedLocale;
  snapshot: LibrarySnapshot;
  preview: PreviewData | null;
  presets: PresetsData;
  accounts: { defaultAccount: string | null; items: AccountSummary[] };
  appearance: ExportAppearance;
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  onPreviewUpdated: (preview: PreviewData) => void;
  onSnapshotUpdated: (snapshot: LibrarySnapshot) => void;
  onOpenAccounts: () => void;
  onToast: (tone: "success" | "danger" | "neutral", text: string) => void;
  onCloseMobile?: () => void;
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
  activeTab,
  onTabChange,
  onPreviewUpdated,
  onSnapshotUpdated,
  onOpenAccounts,
  onToast,
  onCloseMobile,
}: InspectorDrawerProps) {
  const [busy, setBusy] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>("html");
  const [saveToDisk, setSaveToDisk] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState<string>(
    accounts.defaultAccount ?? accounts.items[0]?.id ?? "",
  );
  const resetKey = `${snapshot.library.id}:${preview?.articlePath ?? ""}:${preview?.buildHash ?? ""}`;
  const [scopedState, setScopedState] = useState<{
    key: string;
    customTheme: string;
    checkResult: CheckData | null;
    missingBrowserMsg: string | null;
    browserReadyRetry: boolean;
    draftPlan: DraftPlanData | null;
  }>({
    key: resetKey,
    customTheme: "",
    checkResult: null,
    missingBrowserMsg: null,
    browserReadyRetry: false,
    draftPlan: null,
  });

  const activeScoped =
    scopedState.key === resetKey
      ? scopedState
      : {
          key: resetKey,
          customTheme: "",
          checkResult: null,
          missingBrowserMsg: null,
          browserReadyRetry: false,
          draftPlan: null,
        };
  const customTheme = activeScoped.customTheme;
  const checkResult = activeScoped.checkResult;
  const missingBrowserMsg = activeScoped.missingBrowserMsg;
  const browserReadyRetry = activeScoped.browserReadyRetry;
  const draftPlan = activeScoped.draftPlan;

  const updateScoped = (
    patch: Partial<{
      customTheme: string;
      checkResult: CheckData | null;
      missingBrowserMsg: string | null;
      browserReadyRetry: boolean;
      draftPlan: DraftPlanData | null;
    }>,
  ) => {
    setScopedState((prev) => {
      const base =
        prev.key === resetKey
          ? prev
          : {
              key: resetKey,
              customTheme: "",
              checkResult: null,
              missingBrowserMsg: null,
              browserReadyRetry: false,
              draftPlan: null,
            };
      return { ...base, ...patch };
    });
  };
  const setCustomTheme = (value: string) => updateScoped({ customTheme: value });
  const setCheckResult = (value: CheckData | null) => updateScoped({ checkResult: value });
  const setMissingBrowserMsg = (value: string | null) => updateScoped({ missingBrowserMsg: value });
  const setBrowserReadyRetry = (value: boolean) => updateScoped({ browserReadyRetry: value });
  const setDraftPlan = (value: DraftPlanData | null) => updateScoped({ draftPlan: value });

  const effectiveAccountId = accounts.items.some((item) => item.id === selectedAccountId)
    ? selectedAccountId
    : (accounts.defaultAccount ?? accounts.items[0]?.id ?? "");

  const targetKey = `${snapshot.library.id}:${preview?.articlePath ?? ""}`;
  const targetKeyRef = useRef(targetKey);
  useEffect(() => {
    targetKeyRef.current = targetKey;
  }, [targetKey]);

  const effectiveTheme = preview?.theme.reference ?? snapshot.project.theme;
  const effectiveCodeTheme = preview?.codeTheme.id ?? snapshot.project.codeTheme;
  const effectiveCaption = preview?.imageCaption ?? snapshot.project.imageCaption;

  const themeOptions = presets.themes.some((item) => item.id === effectiveTheme)
    ? presets.themes
    : [{ id: effectiveTheme, name: effectiveTheme }, ...presets.themes];

  const diagnostics = checkResult?.diagnostics ?? preview?.diagnostics ?? [];
  const errorCount = diagnostics.filter((item) => item.severity === "error").length;
  const warningCount = diagnostics.filter((item) => item.severity === "warning").length;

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
    const requestTarget = targetKeyRef.current;
    setBusy(true);
    try {
      const result = await api.checkArticle(snapshot.library.id, preview.articlePath);
      if (targetKeyRef.current !== requestTarget) return;
      setCheckResult(result);
      onToast(
        result.ok ? "success" : "danger",
        result.ok
          ? t("inspector.checkPassed", { warnings: result.warningCount })
          : t("inspector.checkFailed", {
              errors: result.errorCount,
              warnings: result.warningCount,
            }),
      );
    } catch (err) {
      if (targetKeyRef.current !== requestTarget) return;
      onToast("danger", err instanceof Error ? err.message : String(err));
    } finally {
      if (targetKeyRef.current === requestTarget) setBusy(false);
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
    const requestTarget = targetKeyRef.current;
    setBusy(true);
    try {
      const plan = await api.planDraft(snapshot.library.id, {
        articlePath: preview.articlePath,
        ...(effectiveAccountId ? { accountId: effectiveAccountId } : {}),
      });
      if (targetKeyRef.current !== requestTarget) return;
      setDraftPlan(plan);
    } catch (err) {
      if (targetKeyRef.current !== requestTarget) return;
      onToast("danger", err instanceof Error ? err.message : String(err));
    } finally {
      if (targetKeyRef.current === requestTarget) setBusy(false);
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
        expectedAppId: draftPlan.appId,
        expectedAction: draftPlan.action,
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

  const exportFormats: Array<{ id: ExportFormat; label: string }> = [
    { id: "html", label: t("export.formatHtml") },
    { id: "pdf", label: t("export.formatPdf") },
    { id: "png", label: t("export.formatPng") },
  ];

  return (
    <div className="flex h-full flex-col bg-card text-card-foreground">
      {/* Top tab header */}
      <div className="flex shrink-0 items-center justify-between border-b border-border pr-2">
        <UnderlineTabs
          className="flex-1 border-b-0"
          value={activeTab}
          onChange={onTabChange}
          tabs={[
            {
              id: "style",
              label: t("inspector.tabStyle"),
              icon: <Palette className="size-3.5" />,
            },
            {
              id: "deliver",
              label: t("inspector.tabDeliver"),
              icon: <Send className="size-3.5" />,
              ...(errorCount > 0 ? { count: errorCount } : {}),
            },
          ]}
        />
        {onCloseMobile ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onCloseMobile}
            aria-label={t("common.close")}
          >
            <X className="size-4" />
          </Button>
        ) : null}
      </div>

      {/* Scrollable panel body */}
      <div className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
        {activeTab === "style" ? (
          <>
            {preview ? (
              <section className="space-y-4 p-4">
                <div className="space-y-0.5">
                  <h2 className="text-[13px] font-semibold text-foreground">{t("inspector.overrides")}</h2>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {t("inspector.overridesHint")}
                  </p>
                </div>

                {/* Article theme */}
                <div className="space-y-2">
                  <Field
                    label={t("inspector.theme")}
                    htmlFor="inspector-theme-select"
                    action={
                      preview.overrides.theme ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleArticleOption("theme", null)}
                          className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-45"
                        >
                          <RotateCcw className="size-3" />
                          <span>{t("inspector.resetDefault")}</span>
                        </button>
                      ) : undefined
                    }
                  >
                    <Select
                      id="inspector-theme-select"
                      value={effectiveTheme}
                      disabled={busy}
                      onChange={(e) => void handleArticleOption("theme", e.target.value)}
                      className="h-8 text-xs"
                    >
                      {themeOptions.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </Select>
                  </Field>

                  <form
                    className="flex items-center gap-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (customTheme.trim()) {
                        void handleArticleOption("theme", customTheme.trim());
                        setCustomTheme("");
                      }
                    }}
                  >
                    <Input
                      value={customTheme}
                      disabled={busy}
                      placeholder={t("inspector.customThemePlaceholder")}
                      onChange={(e) => setCustomTheme(e.target.value)}
                      className="h-8 font-mono text-xs"
                    />
                    <Button type="submit" variant="outline" size="sm" disabled={busy || !customTheme.trim()}>
                      {t("inspector.applyCustomTheme")}
                    </Button>
                  </form>
                </div>

                {/* Code theme */}
                <Field
                  label={t("inspector.codeTheme")}
                  htmlFor="inspector-code-theme-select"
                  action={
                    preview.overrides.codeTheme ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleArticleOption("codeTheme", null)}
                        className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-45"
                      >
                        <RotateCcw className="size-3" />
                        <span>{t("inspector.resetDefault")}</span>
                      </button>
                    ) : undefined
                  }
                >
                  <Select
                    id="inspector-code-theme-select"
                    value={effectiveCodeTheme}
                    disabled={busy}
                    onChange={(e) => void handleArticleOption("codeTheme", e.target.value)}
                    className="h-8 text-xs"
                  >
                    {presets.codeThemes.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </Select>
                </Field>

                {/* Image caption */}
                <Field
                  label={t("inspector.imageCaption")}
                  htmlFor="inspector-caption-select"
                  action={
                    preview.overrides.imageCaption ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleArticleOption("imageCaption", null)}
                        className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-45"
                      >
                        <RotateCcw className="size-3" />
                        <span>{t("inspector.resetDefault")}</span>
                      </button>
                    ) : undefined
                  }
                >
                  <Select
                    id="inspector-caption-select"
                    value={effectiveCaption}
                    disabled={busy}
                    onChange={(e) => void handleArticleOption("imageCaption", e.target.value)}
                    className="h-8 text-xs"
                  >
                    {presets.imageCaptions.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </section>
            ) : null}

            {/* Library defaults (always visible) */}
            <section className="space-y-3.5 p-4">
              <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                <SlidersHorizontal className="size-3.5 text-muted-foreground" aria-hidden="true" />
                <span>{t("library.defaults")}</span>
              </h2>

              <Field label={t("library.defaultTheme")} htmlFor="default-theme-select">
                <Select
                  id="default-theme-select"
                  value={snapshot.project.theme}
                  disabled={busy}
                  onChange={(e) => void handleProjectDefault({ theme: e.target.value })}
                  className="h-8 text-xs"
                >
                  {presets.themes.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label={t("library.defaultCodeTheme")} htmlFor="default-code-theme-select">
                <Select
                  id="default-code-theme-select"
                  value={snapshot.project.codeTheme}
                  disabled={busy}
                  onChange={(e) => void handleProjectDefault({ codeTheme: e.target.value })}
                  className="h-8 text-xs"
                >
                  {presets.codeThemes.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label={t("library.defaultImageCaption")} htmlFor="default-caption-select">
                <Select
                  id="default-caption-select"
                  value={snapshot.project.imageCaption}
                  disabled={busy}
                  onChange={(e) => void handleProjectDefault({ imageCaption: e.target.value })}
                  className="h-8 text-xs"
                >
                  {presets.imageCaptions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </section>
          </>
        ) : preview ? (
          <>
            {/* Offline Diagnostics */}
            <section className="space-y-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <StatusDot tone={errorCount > 0 ? "err" : warningCount > 0 ? "warn" : "ok"} />
                  <h2 className="text-[13px] font-semibold text-foreground">{t("inspector.diagnostics")}</h2>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={busy}
                  onClick={() => void handleCheck()}
                >
                  <CheckCircle2 className="size-3" />
                  <span>{t("inspector.checkNow")}</span>
                </Button>
              </div>

              {diagnostics.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t("inspector.noDiagnostics")}</p>
              ) : (
                <ul className="divide-y divide-border border-t border-border pt-1">
                  {diagnostics.map((item) => (
                    <li
                      key={`${item.code}-${item.line ?? 0}-${item.severity}-${item.message}`}
                      className="space-y-1 py-2 text-xs leading-relaxed"
                    >
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant={
                            item.severity === "error"
                              ? "destructive"
                              : item.severity === "warning"
                                ? "warning"
                                : "secondary"
                          }
                          className="font-mono"
                        >
                          {item.line !== undefined ? `L${item.line} ` : ""}
                          {item.code}
                        </Badge>
                      </div>
                      <p className="text-foreground text-pretty">{item.message}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* WeChat Draft Box */}
            <section className="space-y-3.5 p-4">
              <div className="space-y-0.5">
                <h2 className="text-[13px] font-semibold text-foreground">{t("draft.title")}</h2>
                <p className="text-[11px] leading-relaxed text-muted-foreground">{t("draft.boundary")}</p>
              </div>

              {accounts.items.length === 0 ? (
                <Alert variant="warning">
                  <div className="flex items-center justify-between gap-2">
                    <span>{t("draft.noAccount")}</span>
                    <Button type="button" variant="outline" size="xs" onClick={onOpenAccounts}>
                      <ShieldCheck className="size-3" />
                      <span>{t("draft.manageAccounts")}</span>
                    </Button>
                  </div>
                </Alert>
              ) : (
                <>
                  <Field label={t("draft.account")} htmlFor="draft-account-select">
                    <Select
                      id="draft-account-select"
                      value={effectiveAccountId}
                      disabled={busy}
                      onChange={(e) => {
                        setSelectedAccountId(e.target.value);
                        setDraftPlan(null);
                      }}
                      className="h-8 text-xs"
                    >
                      {accounts.items.map((account) => (
                        <option key={account.id} value={account.id}>
                          {account.name} ({account.test ? t("accounts.test") : t("accounts.production")})
                        </option>
                      ))}
                    </Select>
                  </Field>

                  {!draftPlan ? (
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      disabled={busy}
                      onClick={() => void handlePlanDraft()}
                      className="w-full"
                    >
                      <Send className="size-3.5" />
                      <span>{t("draft.plan")}</span>
                    </Button>
                  ) : (
                    <div className="overflow-hidden rounded-[10px] border border-brand/35 bg-brand-subtle/40 animate-panel-reveal">
                      <div className="flex items-center justify-between gap-2 border-b border-border px-3.5 py-2.5">
                        <span className="text-xs font-semibold text-foreground">
                          {t("draft.confirmTitle")}
                        </span>
                        <Badge variant="accent">
                          {draftPlan.action === "create" ? t("draft.create") : t("draft.update")}
                        </Badge>
                      </div>
                      <dl className="divide-y divide-border px-3.5 text-xs">
                        <div className="flex items-center justify-between gap-2 py-2">
                          <dt className="text-muted-foreground">{t("draft.account")}</dt>
                          <dd className="truncate font-medium text-foreground">{draftPlan.accountName}</dd>
                        </div>
                        <div className="flex items-center justify-between gap-2 py-2">
                          <dt className="text-muted-foreground">{t("draft.hashLabel")}</dt>
                          <dd className="font-mono text-[11px] tabular-nums text-foreground">
                            {draftPlan.buildHash.slice(0, 10)}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2 py-2">
                          <dt className="text-muted-foreground">{t("draft.uploadsLabel")}</dt>
                          <dd className="font-mono text-[11px] tabular-nums text-foreground">
                            {t("draft.uploadsValue", {
                              uploads: draftPlan.uploads,
                              reused: draftPlan.reusedUploads,
                            })}
                          </dd>
                        </div>
                      </dl>
                      <div className="flex items-center justify-end gap-2 border-t border-border bg-card/70 px-3.5 py-2.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={busy}
                          onClick={() => setDraftPlan(null)}
                        >
                          {t("draft.cancel")}
                        </Button>
                        <Button
                          type="button"
                          variant="accent"
                          size="xs"
                          disabled={busy}
                          onClick={() => void handleConfirmPush()}
                        >
                          {t("draft.confirmPush")}
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>

            {/* Export */}
            <section className="space-y-3.5 p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[13px] font-semibold text-foreground">{t("export.title")}</h2>
                <Badge variant="secondary">
                  {appearance === "night" ? t("preview.night") : t("preview.day")}
                </Badge>
              </div>

              <fieldset
                aria-label={t("export.format")}
                className="grid grid-cols-3 rounded-lg border border-border bg-background p-0.5"
              >
                <legend className="sr-only">{t("export.format")}</legend>
                {exportFormats.map((option) => {
                  const active = exportFormat === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      disabled={busy}
                      onClick={() => setExportFormat(option.id)}
                      className={cn(
                        "inline-flex h-7 cursor-pointer items-center justify-center rounded-md text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring",
                        active
                          ? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-border"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </fieldset>

              <div className="flex items-center justify-between gap-3">
                <label htmlFor="export-save-disk-switch" className="cursor-pointer text-xs text-foreground">
                  {t("export.saveToDisk")}
                </label>
                <Switch
                  id="export-save-disk-switch"
                  checked={saveToDisk}
                  disabled={busy}
                  onCheckedChange={setSaveToDisk}
                />
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void handleExport()}
                className="w-full"
              >
                <Download className="size-3.5" />
                <span>{browserReadyRetry ? t("export.retry") : t("export.run")}</span>
              </Button>

              {missingBrowserMsg ? (
                <Alert variant="warning">
                  <p>{missingBrowserMsg}</p>
                  <Button
                    type="button"
                    variant="default"
                    size="xs"
                    disabled={busy}
                    onClick={() => void handleInstallBrowser()}
                  >
                    {t("export.installBrowser")}
                  </Button>
                </Alert>
              ) : null}
            </section>
          </>
        ) : (
          <div className="p-6 text-center text-xs text-muted-foreground">{t("article.selectPrompt")}</div>
        )}
      </div>
    </div>
  );
}
