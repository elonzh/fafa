import { createOrcaTranslator, resolveOrcaLocale } from "../panel-i18n.ts";
import type {
  OrcaDraftPlanResult,
  OrcaExportAppearance,
  OrcaExportFormat,
  OrcaPresetOption,
  OrcaPreviewBuildResult,
  OrcaWorkspaceState,
} from "../protocol.ts";

interface PreviewBannerAction {
  label: string;
  primary?: boolean;
  onClick: () => void;
}

const orcaApi = typeof globalThis.orca === "object" ? globalThis.orca : undefined;
const locale = resolveOrcaLocale(orcaApi?.locale);
const t = createOrcaTranslator(locale);

function requireElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing preview element #${id}`);
  return element as T;
}

const titleEl = requireElement<HTMLSpanElement>("preview-title");
const hashEl = requireElement<HTMLSpanElement>("preview-hash");
const statusNoteEl = requireElement<HTMLDivElement>("status-note");
const bannerEl = requireElement<HTMLDivElement>("banner");
const bannerTextEl = requireElement<HTMLSpanElement>("banner-text");
const bannerActionsEl = requireElement<HTMLDivElement>("banner-actions");
const viewportEl = requireElement<HTMLDivElement>("viewport");
const emptyStateEl = requireElement<HTMLDivElement>("empty-state");
const frameEl = requireElement<HTMLIFrameElement>("fafa-preview-frame");
const themeSelect = requireElement<HTMLSelectElement>("select-theme");
const codeThemeSelect = requireElement<HTMLSelectElement>("select-code-theme");
const captionSelect = requireElement<HTMLSelectElement>("select-caption");
const exportFormatSelect = requireElement<HTMLSelectElement>("select-export-format");
const refreshBtn = requireElement<HTMLButtonElement>("btn-refresh");
const exportBtn = requireElement<HTMLButtonElement>("btn-export");
const planDraftBtn = requireElement<HTMLButtonElement>("btn-plan-draft");
const deviceButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-device-option]")];
const appearanceButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-appearance-option]")];

let currentState: OrcaWorkspaceState | null = null;
let currentPreview: OrcaPreviewBuildResult | null = null;
let currentPlan: OrcaDraftPlanResult | null = null;
let selectedDevice: "desktop" | "mobile" = "desktop";
let selectedAppearance: OrcaExportAppearance = "day";
let busy = false;

function localizeStaticChrome(): void {
  document.documentElement.lang = locale;
  requireElement<HTMLSpanElement>("label-theme").textContent = t("preview.theme");
  requireElement<HTMLSpanElement>("label-code-theme").textContent = t("preview.codeTheme");
  requireElement<HTMLSpanElement>("label-caption").textContent = t("preview.imageCaption");
  refreshBtn.textContent = t("action.refresh");
  exportBtn.textContent = t("action.export");
  planDraftBtn.textContent = t("action.planDraft");
  if (deviceButtons[0]) deviceButtons[0].textContent = t("preview.desktop");
  if (deviceButtons[1]) deviceButtons[1].textContent = t("preview.mobile");
  if (appearanceButtons[0]) appearanceButtons[0].textContent = t("preview.day");
  if (appearanceButtons[1]) appearanceButtons[1].textContent = t("preview.night");
  emptyStateEl.textContent = t("preview.empty");
}

function setBusy(nextBusy: boolean, message?: string): void {
  busy = nextBusy;
  for (const control of [
    themeSelect,
    codeThemeSelect,
    captionSelect,
    exportFormatSelect,
    refreshBtn,
    exportBtn,
    planDraftBtn,
  ]) {
    control.disabled = nextBusy || !currentPreview;
  }
  refreshBtn.disabled = nextBusy;
  if (message !== undefined) {
    statusNoteEl.textContent = message;
  }
}

function showBanner(
  tone: "error" | "confirm" | "neutral",
  text: string,
  actions: PreviewBannerAction[] = [],
): void {
  bannerEl.hidden = false;
  bannerEl.dataset.tone = tone;
  bannerTextEl.textContent = text;
  bannerActionsEl.replaceChildren();
  for (const action of actions) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action.label;
    if (action.primary) button.className = "primary";
    button.addEventListener("click", action.onClick);
    bannerActionsEl.appendChild(button);
  }
}

function clearBanner(): void {
  bannerEl.hidden = true;
  bannerTextEl.textContent = "";
  bannerActionsEl.replaceChildren();
}

function syncFrameViewportStyles(doc: Document): void {
  const padding = selectedDevice === "mobile" ? "20px" : "24px";
  let override = doc.getElementById("fafa-orca-viewport-style");
  if (!override) {
    override = doc.createElement("style");
    override.id = "fafa-orca-viewport-style";
    doc.head?.appendChild(override);
  }
  override.textContent = `
    html, body { margin: 0; padding: 0; background: #ffffff; }
    .shell { box-sizing: border-box; max-width: none !important; margin: 0 !important; padding: ${padding} !important; box-shadow: none !important; background: #ffffff !important; }
  `;
}

function setDevice(nextDevice?: string): void {
  selectedDevice = nextDevice === "mobile" ? "mobile" : "desktop";
  viewportEl.dataset.device = selectedDevice;
  for (const button of deviceButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.deviceOption === selectedDevice));
  }
  if (frameEl.contentDocument) {
    syncFrameViewportStyles(frameEl.contentDocument);
  }
}

function setAppearance(nextAppearance?: string): void {
  selectedAppearance = nextAppearance === "night" ? "night" : "day";
  document.documentElement.dataset.fafaAppearance = selectedAppearance;
  for (const button of appearanceButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.appearanceOption === selectedAppearance));
  }
  statusNoteEl.textContent =
    selectedAppearance === "night"
      ? t("preview.nightNote")
      : currentPreview
        ? t("preview.copyNotice", { hash: currentPreview.buildHash.slice(0, 10) })
        : "";
}

function populateSelect(
  selectEl: HTMLSelectElement,
  items: readonly OrcaPresetOption[],
  selectedValue: string,
): void {
  selectEl.replaceChildren();
  const hasSelected = items.some((item) => item.id === selectedValue);
  const fullList = hasSelected
    ? items
    : selectedValue
      ? [{ id: selectedValue, name: selectedValue }, ...items]
      : items;
  for (const item of fullList) {
    const option = document.createElement("option");
    option.value = item.id;
    option.textContent = item.name;
    option.selected = item.id === selectedValue;
    selectEl.appendChild(option);
  }
}

async function resolvePreviewHtml(preview: OrcaPreviewBuildResult): Promise<string> {
  if (typeof preview.inlineHtml === "string") return preview.inlineHtml;
  if (!orcaApi || !preview.chunkToken || !preview.chunkCount) return "";
  const parts: string[] = [];
  for (let index = 0; index < preview.chunkCount; index += 1) {
    const response = await orcaApi.plugin.request("fafa.previewChunk", {
      token: preview.chunkToken,
      index,
    });
    parts.push(response.chunk);
  }
  return parts.join("");
}

function renderPreviewDocument(preview: OrcaPreviewBuildResult, html: string): void {
  currentPreview = preview;
  titleEl.textContent = preview.title || preview.articlePath;
  hashEl.hidden = false;
  hashEl.textContent = preview.buildHash.slice(0, 10);
  if (currentState) {
    populateSelect(themeSelect, currentState.presets.themes, preview.theme.reference);
    populateSelect(codeThemeSelect, currentState.presets.codeThemes, preview.codeTheme.id);
    populateSelect(captionSelect, currentState.presets.imageCaptions, preview.imageCaption);
  }
  emptyStateEl.hidden = true;
  frameEl.hidden = false;
  frameEl.srcdoc = html;
  frameEl.addEventListener(
    "load",
    () => {
      if (frameEl.contentDocument) {
        syncFrameViewportStyles(frameEl.contentDocument);
        const contentHeight = frameEl.contentDocument.documentElement?.scrollHeight ?? 0;
        if (contentHeight > 0) {
          frameEl.style.minHeight = `${Math.max(contentHeight + 24, 480)}px`;
        }
      }
    },
    { once: true },
  );
  statusNoteEl.textContent =
    selectedAppearance === "night"
      ? t("preview.nightNote")
      : t("preview.copyNotice", { hash: preview.buildHash.slice(0, 10) });
}

function renderEmpty(message?: string): void {
  currentPreview = null;
  currentPlan = null;
  titleEl.textContent = t("preview.title");
  hashEl.hidden = true;
  frameEl.hidden = true;
  frameEl.srcdoc = "";
  emptyStateEl.hidden = false;
  emptyStateEl.textContent = message || t("preview.empty");
}

async function loadPreview(targetRoot?: string, targetArticlePath?: string): Promise<void> {
  if (!orcaApi) return;
  setBusy(true, t("preview.loading"));
  clearBanner();
  try {
    currentState = await orcaApi.plugin.request("fafa.state", { locale });
    const root = targetRoot ?? currentState.activeProjectRoot;
    const articlePath = targetArticlePath ?? currentState.selectedArticlePath;
    if (!root || !articlePath) {
      renderEmpty(t("preview.empty"));
      return;
    }
    const preview = await orcaApi.plugin.request("fafa.previewBuild", {
      root,
      articlePath,
      locale,
    });
    if (!preview) {
      renderEmpty(t("preview.empty"));
      return;
    }
    const html = await resolvePreviewHtml(preview);
    renderPreviewDocument(preview, html);
  } catch (error) {
    showBanner("error", error instanceof Error ? error.message : String(error));
  } finally {
    setBusy(false);
  }
}

async function applyOption(field: "theme" | "codeTheme" | "imageCaption", value: string): Promise<void> {
  if (!currentPreview || !orcaApi) return;
  setBusy(true);
  clearBanner();
  currentPlan = null;
  try {
    const preview = await orcaApi.plugin.request("fafa.setArticleOption", {
      root: currentPreview.root,
      articlePath: currentPreview.articlePath,
      field,
      value,
      locale,
    });
    const html = await resolvePreviewHtml(preview);
    renderPreviewDocument(preview, html);
  } catch (error) {
    showBanner("error", error instanceof Error ? error.message : String(error));
  } finally {
    setBusy(false);
  }
}

function decodeBase64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
}

async function handleInstallBrowser(): Promise<void> {
  if (!orcaApi) return;
  setBusy(true);
  clearBanner();
  try {
    const installed = await orcaApi.plugin.request("fafa.installBrowser");
    showBanner("confirm", t("export.browserInstalled", { source: installed.browser.source ?? "managed" }), [
      {
        label: t("action.retryExport"),
        primary: true,
        onClick: () => void handleExport(),
      },
    ]);
  } catch (error) {
    showBanner("error", error instanceof Error ? error.message : String(error));
  } finally {
    setBusy(false);
  }
}

async function handleExport(): Promise<void> {
  if (!currentPreview || !orcaApi) return;
  const rawFormat = exportFormatSelect.value;
  const format: OrcaExportFormat = rawFormat === "pdf" || rawFormat === "png" ? rawFormat : "html";
  setBusy(true);
  clearBanner();
  try {
    const result = await orcaApi.plugin.request("fafa.exportArticle", {
      root: currentPreview.root,
      articlePath: currentPreview.articlePath,
      format,
      appearance: selectedAppearance,
      returnInline: Boolean(orcaApi.files?.saveAs),
    });

    if (result.status === "missingBrowser") {
      showBanner("error", result.errorMessage || t("export.missingBrowser"), [
        {
          label: t("action.installBrowser"),
          primary: true,
          onClick: () => void handleInstallBrowser(),
        },
      ]);
      return;
    }

    if (orcaApi.files?.saveAs && (result.inlineText !== undefined || result.inlineBase64 !== undefined)) {
      const saved = await orcaApi.files.saveAs({
        suggestedName: result.filename,
        mimeType: result.mimeType,
        data:
          result.inlineText !== undefined
            ? result.inlineText
            : decodeBase64ToArrayBuffer(result.inlineBase64 ?? ""),
      });
      statusNoteEl.textContent =
        saved.status === "saved"
          ? t("export.savedAs", { filename: result.filename ?? "" })
          : t("export.cancelled");
      return;
    }

    statusNoteEl.textContent = t("export.succeeded", {
      path: result.outputPath ?? result.filename ?? "",
    });
  } catch (error) {
    showBanner("error", error instanceof Error ? error.message : String(error));
  } finally {
    setBusy(false);
  }
}

async function handleConfirmPush(): Promise<void> {
  if (!currentPlan || !orcaApi) return;
  setBusy(true);
  try {
    const receipt = await orcaApi.plugin.request("fafa.pushDraft", {
      root: currentPlan.root,
      articlePath: currentPlan.articlePath,
      accountId: currentPlan.accountId,
      expectedBuildHash: currentPlan.buildHash,
      confirmed: true,
    });
    currentPlan = null;
    clearBanner();
    statusNoteEl.textContent = t("draft.pushSucceeded", {
      action: receipt.action === "created" ? t("draft.actionCreated") : t("draft.actionUpdated"),
      mediaId: receipt.mediaId,
    });
  } catch (error) {
    showBanner("error", error instanceof Error ? error.message : String(error));
  } finally {
    setBusy(false);
  }
}

async function handlePlanDraft(): Promise<void> {
  if (!currentPreview || !orcaApi) return;
  setBusy(true);
  clearBanner();
  try {
    const plan = await orcaApi.plugin.request("fafa.planDraft", {
      root: currentPreview.root,
      articlePath: currentPreview.articlePath,
      ...(currentState?.selectedAccountId ? { accountId: currentState.selectedAccountId } : {}),
    });
    currentPlan = plan;
    const actionLabel = plan.action === "create" ? t("draft.create") : t("draft.update");
    showBanner(
      "confirm",
      t("draft.confirmBody", {
        account: plan.accountName,
        action: actionLabel,
        hash: plan.buildHash.slice(0, 10),
        uploads: plan.uploads,
        reused: plan.reusedUploads,
      }),
      [
        {
          label: t("action.confirmPush"),
          primary: true,
          onClick: () => void handleConfirmPush(),
        },
        {
          label: t("action.cancel"),
          primary: false,
          onClick: () => {
            currentPlan = null;
            clearBanner();
          },
        },
      ],
    );
  } catch (error) {
    showBanner("error", error instanceof Error ? error.message : String(error));
  } finally {
    setBusy(false);
  }
}

for (const button of deviceButtons) {
  button.addEventListener("click", () => setDevice(button.dataset.deviceOption));
}

for (const button of appearanceButtons) {
  button.addEventListener("click", () => setAppearance(button.dataset.appearanceOption));
}

refreshBtn.addEventListener("click", () => {
  void loadPreview(currentPreview?.root, currentPreview?.articlePath);
});

themeSelect.addEventListener("change", () => {
  void applyOption("theme", themeSelect.value);
});

codeThemeSelect.addEventListener("change", () => {
  void applyOption("codeTheme", codeThemeSelect.value);
});

captionSelect.addEventListener("change", () => {
  void applyOption("imageCaption", captionSelect.value);
});

exportBtn.addEventListener("click", () => {
  void handleExport();
});

planDraftBtn.addEventListener("click", () => {
  void handlePlanDraft();
});

localizeStaticChrome();
setDevice("desktop");
setAppearance("day");

if (orcaApi) {
  orcaApi.plugin.on("fafa.previewRequested", (payload) => {
    void loadPreview(payload.root, payload.articlePath);
  });
  orcaApi.plugin.on("fafa.stateChanged", () => {
    if (currentState?.settings?.autoRefreshPreview !== false && !busy) {
      void loadPreview();
    }
  });
  void loadPreview();
} else {
  renderEmpty(t("preview.empty"));
}
