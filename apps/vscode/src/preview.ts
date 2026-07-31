import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import type { BuildResult } from "@fafa/application";
import type { ExportAppearance } from "@fafa/exporter";
import {
  listCodeHighlightThemes,
  listImageCaptionModes,
  listWechatThemePresets,
} from "@fafa/renderer-wechat";
import * as vscode from "vscode";
import type { ExportActionResult } from "./export.js";
import { createVscodeTranslator, resolveVscodeLocale } from "./i18n.js";
import { type ArticleTarget, injectPreviewCsp } from "./model.js";

const locale = resolveVscodeLocale(vscode.env.language);
const t = createVscodeTranslator(vscode.env.language);

interface PreviewEntry {
  target: ArticleTarget;
  build: BuildResult;
  panel: vscode.WebviewPanel;
}

export interface PreviewDocumentBuild {
  previewHtml: BuildResult["previewHtml"];
  theme: Pick<BuildResult["theme"], "reference" | "name" | "description">;
  codeTheme: Pick<BuildResult["codeTheme"], "id" | "name">;
  metadata: Pick<BuildResult["metadata"], "imageCaption">;
}

interface PreviewActions {
  changeTheme: (target: ArticleTarget, reference: string) => Promise<BuildResult>;
  chooseTheme: (target: ArticleTarget) => Promise<BuildResult | undefined>;
  changeCodeTheme: (target: ArticleTarget, reference: string) => Promise<BuildResult>;
  chooseCodeTheme: (target: ArticleTarget) => Promise<BuildResult | undefined>;
  changeImageCaption: (target: ArticleTarget, reference: string) => Promise<BuildResult>;
  exportArticle: (target: ArticleTarget, appearance?: ExportAppearance) => Promise<ExportActionResult>;
  planDraft: (target: ArticleTarget) => Promise<string>;
  pushDraft: (target: ArticleTarget) => Promise<string>;
  revealSource: (target: ArticleTarget, line: number) => Promise<void>;
  reportError: (error: unknown) => void;
}

interface PreviewMessage {
  type?: unknown;
  appearance?: unknown;
  reference?: unknown;
  line?: unknown;
}

function previewKey(root: string, articlePath: string): string {
  return `${root}\0${articlePath}`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function localizedThemeName(build: BuildResult): string {
  return (
    listWechatThemePresets(locale).find(({ id }) => id === build.theme.reference)?.name ?? build.theme.name
  );
}

export function previewHtml(
  build: PreviewDocumentBuild,
  webview: Pick<vscode.Webview, "cspSource">,
  initialStatus = "",
): string {
  const nonce = randomBytes(16).toString("hex");
  const presets = listWechatThemePresets(locale);
  const themes = presets.some((preset) => preset.id === build.theme.reference)
    ? presets
    : [
        {
          id: build.theme.reference,
          name: t("preview.current", { name: build.theme.name }),
          description: build.theme.description,
        },
        ...presets,
      ];
  const options = themes
    .map(
      (theme) =>
        `<option value="${escapeHtml(theme.id)}"${
          theme.id === build.theme.reference ? " selected" : ""
        }>${escapeHtml(theme.name)}</option>`,
    )
    .join("");
  const codeThemeOptions = listCodeHighlightThemes(locale)
    .map(
      (theme) =>
        `<option value="${escapeHtml(theme.id)}"${
          theme.id === build.codeTheme.id ? " selected" : ""
        }>${escapeHtml(theme.name)}</option>`,
    )
    .join("");
  const imageCaptionOptions = listImageCaptionModes(locale)
    .map(
      (mode) =>
        `<option value="${escapeHtml(mode.id)}"${
          mode.id === build.metadata.imageCaption ? " selected" : ""
        }>${escapeHtml(mode.name)}</option>`,
    )
    .join("");
  const actions = `<aside class="fafa-preview-actions" lang="${locale}" aria-label="${escapeHtml(t("preview.actions"))}">
  <section id="fafa-preview-menu" class="fafa-preview-menu" aria-label="${escapeHtml(t("preview.menu"))}" hidden>
    <header><strong>FaFa</strong><span>${escapeHtml(t("preview.articleActions"))}</span></header>
    <label class="fafa-preview-field"><span>${escapeHtml(t("preview.theme"))}</span><select id="fafa-theme" aria-label="${escapeHtml(t("preview.theme"))}">${options}<option value="__choose__">${escapeHtml(t("preview.customCss"))}</option></select></label>
    <label class="fafa-preview-field"><span>${escapeHtml(t("preview.codeTheme"))}</span><select id="fafa-code-theme" aria-label="${escapeHtml(t("preview.codeTheme"))}">${codeThemeOptions}</select></label>
    <label class="fafa-preview-field"><span>${escapeHtml(t("preview.caption"))}</span><select id="fafa-image-caption" aria-label="${escapeHtml(t("preview.caption"))}">${imageCaptionOptions}</select></label>
    <fieldset class="fafa-preview-device-picker">
      <legend>${escapeHtml(t("preview.width"))}</legend>
      <div class="fafa-preview-device-options">
        <button type="button" data-fafa-device-option="desktop" aria-pressed="true">${escapeHtml(t("preview.desktop"))}</button>
        <button type="button" data-fafa-device-option="mobile" aria-pressed="false">${escapeHtml(t("preview.mobile"))}</button>
      </div>
    </fieldset>
    <fieldset class="fafa-preview-appearance-picker">
      <legend>${escapeHtml(t("preview.appearance"))}</legend>
      <div class="fafa-preview-appearance-options">
        <button type="button" data-fafa-appearance-option="day" aria-pressed="true">${escapeHtml(t("preview.day"))}</button>
        <button type="button" data-fafa-appearance-option="night" aria-pressed="false">${escapeHtml(t("preview.night"))}</button>
      </div>
    </fieldset>
    <div class="fafa-preview-buttons">
      <button type="button" data-fafa-action="exportArticle">${escapeHtml(t("preview.export"))}</button>
      <button type="button" data-fafa-action="planDraft">${escapeHtml(t("preview.plan"))}</button>
      <button type="button" class="fafa-primary" data-fafa-action="pushDraft">${escapeHtml(t("preview.push"))}</button>
    </div>
    <label class="fafa-preview-sync"><input id="fafa-sync-scroll" type="checkbox" checked><span>${escapeHtml(t("preview.syncScroll"))}</span></label>
    <output id="fafa-preview-status" aria-live="polite">${escapeHtml(initialStatus)}</output>
  </section>
  <button id="fafa-preview-fab" class="fafa-preview-fab" type="button" aria-expanded="false" aria-controls="fafa-preview-menu" aria-label="${escapeHtml(t("preview.openMenu"))}" title="${escapeHtml(t("preview.actionTitle"))}"><span aria-hidden="true">${escapeHtml(t("preview.fab"))}</span></button>
</aside>`;
  const previewViewportStart = `${actions}<div class="fafa-preview-stage"><div id="fafa-preview-device" class="fafa-preview-viewport" data-fafa-device="desktop" aria-label="${escapeHtml(t("preview.desktopAria"))}">`;
  const previewViewportEnd = "</div></div>";
  const style = `<style>
.fafa-preview-stage{box-sizing:border-box;min-height:100vh;overflow:hidden;transition:background-color .16s ease}
.fafa-preview-viewport{box-sizing:border-box;min-height:100vh;margin:0 auto;background:#fff;transition:width .16s ease,background-color .16s ease}
.fafa-preview-viewport[data-fafa-device="desktop"]{width:100%}
.fafa-preview-viewport[data-fafa-device="desktop"] .shell{box-sizing:border-box;max-width:none;margin:0;padding:24px;box-shadow:none}
.fafa-preview-viewport[data-fafa-device="mobile"]{width:min(390px,100%)}
.fafa-preview-viewport[data-fafa-device="mobile"] .shell{box-sizing:border-box;max-width:none;margin:0;padding:20px;box-shadow:none}
.fafa-preview-actions{position:fixed;right:22px;bottom:22px;z-index:1000;color:#1f2937;font:12px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
.fafa-preview-menu{position:absolute;right:0;bottom:58px;box-sizing:border-box;width:min(320px,calc(100vw - 32px));max-height:calc(100vh - 96px);padding:14px;overflow-y:auto;border:1px solid #e5e7eb;border-radius:12px;background:rgba(255,255,255,.98);box-shadow:0 16px 42px rgba(15,23,42,.2);backdrop-filter:blur(12px)}
.fafa-preview-menu[hidden]{display:none}.fafa-preview-menu header{display:flex;align-items:baseline;gap:8px;margin-bottom:12px}.fafa-preview-menu header strong{font-size:15px}.fafa-preview-menu header span{color:#6b7280}
.fafa-preview-field{display:grid;gap:6px}.fafa-preview-field+.fafa-preview-field{margin-top:10px}.fafa-preview-field>span{color:#4b5563}.fafa-preview-field select{width:100%}
.fafa-preview-device-picker,.fafa-preview-appearance-picker{margin:10px 0 0;padding:0;border:0}.fafa-preview-device-picker legend,.fafa-preview-appearance-picker legend{margin-bottom:6px;padding:0;color:#4b5563}
.fafa-preview-device-options,.fafa-preview-appearance-options{display:grid;grid-template-columns:1fr 1fr;gap:6px}.fafa-preview-device-options button[aria-pressed="true"],.fafa-preview-appearance-options button[aria-pressed="true"]{border-color:#2563eb;background:#eff6ff;color:#1d4ed8;font-weight:600}
.fafa-preview-buttons{display:grid;grid-template-columns:1fr 1fr 1.35fr;gap:8px;margin-top:10px}
.fafa-preview-menu button,.fafa-preview-menu select{height:34px;border:1px solid #d1d5db;border-radius:7px;background:#fff;color:#111827;font:inherit}
.fafa-preview-menu button{padding:0 10px;cursor:pointer}.fafa-preview-menu button:hover{background:#f3f4f6}.fafa-preview-menu button:disabled,.fafa-preview-menu select:disabled{cursor:wait;opacity:.55}
.fafa-preview-menu .fafa-primary{border-color:#2563eb;background:#2563eb;color:#fff}.fafa-preview-menu .fafa-primary:hover{background:#1d4ed8}
.fafa-preview-sync{display:flex;align-items:center;gap:7px;margin-top:12px;color:#4b5563;cursor:pointer}
#fafa-preview-status{display:block;min-height:17px;margin-top:8px;color:#4b5563}#fafa-preview-status[data-fafa-status="error"]{color:#b91c1c}
.fafa-preview-fab{display:grid;width:48px;height:48px;margin-left:auto;padding:0;place-items:center;border:0;border-radius:50%;background:#2563eb;color:#fff;box-shadow:0 8px 24px rgba(37,99,235,.38);cursor:pointer;font:700 18px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;transition:transform .16s ease,box-shadow .16s ease}
.fafa-preview-fab:hover{transform:translateY(-1px);box-shadow:0 10px 28px rgba(37,99,235,.45)}.fafa-preview-fab:focus-visible{outline:3px solid rgba(37,99,235,.28);outline-offset:3px}.fafa-preview-fab.is-busy span{animation:fafa-pulse 1s ease-in-out infinite}
html[data-fafa-appearance="night"],html[data-fafa-appearance="night"] body,html[data-fafa-appearance="night"] .fafa-preview-stage{background:#111827;color-scheme:dark}
html[data-fafa-appearance="night"] .fafa-preview-viewport{background:#191919}
html[data-fafa-appearance="night"] .fafa-preview-viewport .shell{background:#fff}
html[data-fafa-appearance="night"] .fafa-preview-actions{color:#f3f4f6}
html[data-fafa-appearance="night"] .fafa-preview-menu{border-color:#374151;background:rgba(17,24,39,.98);box-shadow:0 16px 42px rgba(0,0,0,.48)}
html[data-fafa-appearance="night"] .fafa-preview-menu header span,html[data-fafa-appearance="night"] .fafa-preview-field>span,html[data-fafa-appearance="night"] .fafa-preview-device-picker legend,html[data-fafa-appearance="night"] .fafa-preview-appearance-picker legend,html[data-fafa-appearance="night"] .fafa-preview-sync,html[data-fafa-appearance="night"] #fafa-preview-status{color:#cbd5e1}
html[data-fafa-appearance="night"] .fafa-preview-menu button,html[data-fafa-appearance="night"] .fafa-preview-menu select{border-color:#4b5563;background:#1f2937;color:#f9fafb}
html[data-fafa-appearance="night"] .fafa-preview-menu button:hover{background:#374151}
html[data-fafa-appearance="night"] .fafa-preview-device-options button[aria-pressed="true"],html[data-fafa-appearance="night"] .fafa-preview-appearance-options button[aria-pressed="true"]{border-color:#60a5fa;background:#1e3a8a;color:#dbeafe}
html[data-fafa-appearance="night"] .fafa-preview-menu .fafa-primary{border-color:#3b82f6;background:#2563eb;color:#fff}
html[data-fafa-appearance="night"] .fafa-preview-fab:focus-visible,html[data-fafa-appearance="night"] .fafa-preview-menu button:focus-visible,html[data-fafa-appearance="night"] .fafa-preview-menu select:focus-visible,html[data-fafa-appearance="night"] .fafa-preview-sync input:focus-visible{outline:3px solid #93c5fd;outline-offset:3px}
html[data-fafa-appearance="night"] #fafa-preview-status[data-fafa-status="error"]{color:#fca5a5}
[data-fafa-line]{scroll-margin-top:16px}
@keyframes fafa-pulse{50%{opacity:.42}}
@media(max-width:480px){.fafa-preview-actions{right:14px;bottom:14px}.fafa-preview-menu{width:calc(100vw - 28px)}}
</style>`;
  const script = `<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const previousState = vscode.getState() || {};
const theme = document.getElementById("fafa-theme");
const codeTheme = document.getElementById("fafa-code-theme");
const imageCaption = document.getElementById("fafa-image-caption");
const device = document.getElementById("fafa-preview-device");
const deviceOptions = [...document.querySelectorAll("[data-fafa-device-option]")];
const appearanceOptions = [...document.querySelectorAll("[data-fafa-appearance-option]")];
const sync = document.getElementById("fafa-sync-scroll");
const status = document.getElementById("fafa-preview-status");
const menu = document.getElementById("fafa-preview-menu");
const menuToggle = document.getElementById("fafa-preview-fab");
const controls = [theme, codeTheme, imageCaption, ...document.querySelectorAll("[data-fafa-action]")];
sync.checked = previousState.syncScroll !== false;
let selectedDevice = previousState.device === "mobile" ? "mobile" : "desktop";
let selectedAppearance = previousState.appearance === "night" ? "night" : "day";
let programmaticScrollUntil = 0;
let scrollFrame = 0;

function setMenuOpen(open) {
  menu.hidden = !open;
  menuToggle.setAttribute("aria-expanded", String(open));
  menuToggle.setAttribute("aria-label", open ? ${JSON.stringify(t("preview.closeMenu"))} : ${JSON.stringify(t("preview.openMenu"))});
}

function setBusy(message) {
  status.textContent = message;
  menuToggle.classList.add("is-busy");
  menuToggle.setAttribute("aria-busy", "true");
  controls.forEach((control) => { control.disabled = true; });
}

function clearBusy(message, error) {
  status.textContent = message || "";
  status.dataset.fafaStatus = error ? "error" : "normal";
  menuToggle.classList.remove("is-busy");
  menuToggle.removeAttribute("aria-busy");
  controls.forEach((control) => { control.disabled = false; });
}

function rememberState() {
  vscode.setState({
    scrollY: window.scrollY,
    syncScroll: sync.checked,
    device: selectedDevice,
    appearance: selectedAppearance,
  });
}

function visibleSourceMarker() {
  const markers = [...document.querySelectorAll("[data-fafa-line]")];
  if (!markers.length) return undefined;
  const probe = 12;
  let nearest = markers[0];
  for (const marker of markers) {
    if (marker.getBoundingClientRect().top <= probe) nearest = marker;
    else break;
  }
  return nearest;
}

function setDevice(nextDevice, preservePosition) {
  const anchor = preservePosition ? visibleSourceMarker() : undefined;
  selectedDevice = nextDevice === "mobile" ? "mobile" : "desktop";
  device.dataset.fafaDevice = selectedDevice;
  device.setAttribute(
    "aria-label",
    selectedDevice === "mobile" ? ${JSON.stringify(t("preview.mobileAria"))} : ${JSON.stringify(t("preview.desktopAria"))},
  );
  deviceOptions.forEach((option) => {
    option.setAttribute("aria-pressed", String(option.dataset.fafaDeviceOption === selectedDevice));
  });
  rememberState();
  if (anchor) requestAnimationFrame(() => anchor.scrollIntoView({ block: "start", behavior: "auto" }));
}

function setAppearance(nextAppearance) {
  selectedAppearance = nextAppearance === "night" ? "night" : "day";
  document.documentElement.dataset.fafaAppearance = selectedAppearance;
  appearanceOptions.forEach((option) => {
    option.setAttribute(
      "aria-pressed",
      String(option.dataset.fafaAppearanceOption === selectedAppearance),
    );
  });
  rememberState();
}

menuToggle.addEventListener("click", () => {
  setMenuOpen(menu.hidden);
});

document.addEventListener("pointerdown", (event) => {
  if (!menu.hidden && !document.querySelector(".fafa-preview-actions").contains(event.target)) {
    setMenuOpen(false);
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !menu.hidden) {
    setMenuOpen(false);
    menuToggle.focus();
  }
});

theme.addEventListener("change", () => {
  if (theme.value === "__choose__") {
    setBusy(${JSON.stringify(t("preview.choosingTheme"))});
    vscode.postMessage({ type: "chooseTheme" });
    return;
  }
  setBusy(${JSON.stringify(t("preview.changingTheme"))});
  vscode.postMessage({ type: "changeTheme", reference: theme.value });
});

codeTheme.addEventListener("change", () => {
  setBusy(${JSON.stringify(t("preview.changingCodeTheme"))});
  vscode.postMessage({ type: "changeCodeTheme", reference: codeTheme.value });
});

imageCaption.addEventListener("change", () => {
  setBusy(${JSON.stringify(t("preview.changingCaption"))});
  vscode.postMessage({ type: "changeImageCaption", reference: imageCaption.value });
});

deviceOptions.forEach((option) => {
  option.addEventListener("click", () => {
    setDevice(option.dataset.fafaDeviceOption, true);
  });
});

appearanceOptions.forEach((option) => {
  option.addEventListener("click", () => {
    setAppearance(option.dataset.fafaAppearanceOption);
  });
});

document.querySelectorAll("[data-fafa-action]").forEach((button) => {
  button.addEventListener("click", () => {
    const action = button.dataset.fafaAction;
    setBusy(
      action === "pushDraft"
        ? ${JSON.stringify(t("preview.syncingDraft"))}
        : action === "exportArticle"
          ? ${JSON.stringify(t("preview.exporting"))}
          : ${JSON.stringify(t("preview.planningDraft"))},
    );
    vscode.postMessage(
      action === "exportArticle"
        ? { type: action, appearance: selectedAppearance }
        : { type: action },
    );
  });
});

sync.addEventListener("change", rememberState);

window.addEventListener("message", (event) => {
  const message = event.data;
  if (message?.type === "actionResult") {
    clearBusy(message.message, Boolean(message.error));
    if (message.cancelled === "theme") theme.value = ${JSON.stringify(build.theme.reference)};
    if (message.cancelled === "codeTheme") codeTheme.value = ${JSON.stringify(build.codeTheme.id)};
    return;
  }
  if (message?.type !== "scrollToLine" || !sync.checked) return;
  const line = Number(message.line);
  const markers = [...document.querySelectorAll("[data-fafa-line]")];
  if (!markers.length || !Number.isFinite(line)) return;
  const target = markers.reduce((best, marker) => {
    const markerLine = Number(marker.dataset.fafaLine);
    const bestLine = Number(best.dataset.fafaLine);
    return markerLine <= line && markerLine >= bestLine ? marker : best;
  }, markers[0]);
  programmaticScrollUntil = Date.now() + 300;
  target.scrollIntoView({ block: "start", behavior: "auto" });
});

window.addEventListener("scroll", () => {
  if (scrollFrame) return;
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0;
    rememberState();
    if (!sync.checked || Date.now() < programmaticScrollUntil) return;
    const nearest = visibleSourceMarker();
    if (!nearest) return;
    vscode.postMessage({ type: "revealSource", line: Number(nearest.dataset.fafaLine) });
  });
}, { passive: true });

requestAnimationFrame(() => {
  setAppearance(selectedAppearance);
  setDevice(selectedDevice, false);
  if (Number.isFinite(previousState.scrollY)) window.scrollTo(0, previousState.scrollY);
  setMenuOpen(Boolean(status.textContent.trim()));
  vscode.postMessage({ type: "ready" });
});
</script>`;

  const withStyle = build.previewHtml.replace("</head>", `${style}</head>`);
  const withViewport = withStyle.replace(/<body(?:\s[^>]*)?>/i, (body) => `${body}${previewViewportStart}`);
  const interactive = withViewport.replace("</body>", `${previewViewportEnd}${script}</body>`);
  const withAppearance = interactive.replace(/<html(?:\s[^>]*)?>/i, (html) =>
    html.replace(/>$/u, ' data-fafa-appearance="day">'),
  );
  return injectPreviewCsp(withAppearance, webview.cspSource, nonce);
}

export class PreviewManager implements vscode.Disposable {
  private readonly entries = new Map<string, PreviewEntry>();
  private activeKey: string | undefined;

  constructor(private readonly actions: PreviewActions) {}

  open(target: ArticleTarget, build: BuildResult): void {
    const key = previewKey(target.root, target.articlePath);
    const current = this.entries.get(key);
    if (current) {
      current.target = target;
      current.build = build;
      this.activeKey = key;
      current.panel.reveal(vscode.ViewColumn.Beside, true);
      this.update(current);
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      "fafa.preview",
      `FaFa: ${build.metadata.title}`,
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] },
    );
    const entry = { target, build, panel };
    this.entries.set(key, entry);
    this.activeKey = key;
    const subscriptions = [
      panel.webview.onDidReceiveMessage((message: unknown) => {
        void this.handleMessage(entry, message);
      }),
      panel.onDidChangeViewState((event) => {
        if (event.webviewPanel.active) this.activeKey = key;
      }),
    ];
    panel.onDidDispose(() => {
      for (const subscription of subscriptions) subscription.dispose();
      this.entries.delete(key);
      if (this.activeKey === key) this.activeKey = undefined;
    });
    this.update(entry);
  }

  activeTarget(): ArticleTarget | undefined {
    const entry = this.activeKey ? this.entries.get(this.activeKey) : undefined;
    return entry?.target;
  }

  updateOpen(root: string, articlePath: string, build: BuildResult): void {
    const entry = this.entries.get(previewKey(root, articlePath));
    if (entry) {
      entry.build = build;
      this.update(entry);
    }
  }

  syncFromEditor(sourcePath: string, line: number): void {
    const normalized = resolve(sourcePath);
    for (const entry of this.entries.values()) {
      if (resolve(join(entry.target.root, entry.target.articlePath)) !== normalized) continue;
      if (!entry.panel.visible) continue;
      void this.postMessage(entry, { type: "scrollToLine", line });
    }
  }

  openArticles(root: string): string[] {
    return [...this.entries.values()]
      .filter((entry) => entry.target.root === root)
      .map((entry) => entry.target.articlePath);
  }

  dispose(): void {
    for (const { panel } of this.entries.values()) panel.dispose();
    this.entries.clear();
  }

  private update(entry: PreviewEntry, status = ""): void {
    entry.panel.title = `FaFa: ${entry.build.metadata.title}`;
    entry.panel.webview.html = previewHtml(entry.build, entry.panel.webview, status);
  }

  private async handleMessage(entry: PreviewEntry, message: unknown): Promise<void> {
    const payload =
      message && typeof message === "object" ? (message as PreviewMessage) : ({} as PreviewMessage);
    const type = payload.type;
    try {
      if (type === "changeTheme" && typeof payload.reference === "string") {
        entry.build = await this.actions.changeTheme(entry.target, payload.reference);
        this.update(entry, t("preview.themeChanged", { name: localizedThemeName(entry.build) }));
        return;
      }
      if (type === "chooseTheme") {
        const build = await this.actions.chooseTheme(entry.target);
        if (build) {
          entry.build = build;
          this.update(entry, t("preview.themeChanged", { name: localizedThemeName(build) }));
        } else {
          await this.postMessage(entry, {
            type: "actionResult",
            message: t("preview.themeUnchanged"),
            cancelled: "theme",
          });
        }
        return;
      }
      if (type === "changeCodeTheme" && typeof payload.reference === "string") {
        entry.build = await this.actions.changeCodeTheme(entry.target, payload.reference);
        this.update(entry, t("preview.codeThemeChanged", { name: entry.build.codeTheme.name }));
        return;
      }
      if (type === "chooseCodeTheme") {
        const build = await this.actions.chooseCodeTheme(entry.target);
        if (build) {
          entry.build = build;
          this.update(entry, t("preview.codeThemeChanged", { name: build.codeTheme.name }));
        } else {
          await this.postMessage(entry, {
            type: "actionResult",
            message: t("preview.codeThemeUnchanged"),
            cancelled: "codeTheme",
          });
        }
        return;
      }
      if (type === "changeImageCaption" && typeof payload.reference === "string") {
        entry.build = await this.actions.changeImageCaption(entry.target, payload.reference);
        const selected = listImageCaptionModes(locale).find(
          ({ id }) => id === entry.build.metadata.imageCaption,
        );
        this.update(
          entry,
          t("preview.captionChanged", {
            name: selected?.name ?? payload.reference,
          }),
        );
        return;
      }
      if (type === "planDraft") {
        const result = await this.actions.planDraft(entry.target);
        await this.postMessage(entry, { type: "actionResult", message: result });
        return;
      }
      if (type === "exportArticle") {
        const appearance: ExportAppearance = payload.appearance === "night" ? "night" : "day";
        const result = await this.actions.exportArticle(entry.target, appearance);
        await this.postMessage(entry, { type: "actionResult", message: result.message });
        return;
      }
      if (type === "pushDraft") {
        const result = await this.actions.pushDraft(entry.target);
        await this.postMessage(entry, { type: "actionResult", message: result });
        return;
      }
      if (type === "revealSource" && typeof payload.line === "number" && Number.isFinite(payload.line)) {
        await this.actions.revealSource(entry.target, payload.line);
        return;
      }
      if (type === "ready") {
        const sourcePath = resolve(join(entry.target.root, entry.target.articlePath));
        const editor = vscode.window.visibleTextEditors.find(
          (candidate) => resolve(candidate.document.uri.fsPath) === sourcePath,
        );
        const range = editor?.visibleRanges[0];
        if (range) {
          await this.postMessage(entry, {
            type: "scrollToLine",
            line: range.start.line + 1,
          });
        }
      }
    } catch (error) {
      this.actions.reportError(error);
      await this.postMessage(entry, {
        type: "actionResult",
        message: error instanceof Error ? error.message : String(error),
        error: true,
        cancelled:
          type === "changeTheme" || type === "chooseTheme"
            ? "theme"
            : type === "changeCodeTheme" || type === "chooseCodeTheme"
              ? "codeTheme"
              : undefined,
      });
    }
  }

  private postMessage(entry: PreviewEntry, message: unknown): Thenable<boolean> {
    const send = entry.panel.webview.postMessage.bind(entry.panel.webview);
    return send(message);
  }
}
