import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import type { BuildResult } from "@fafa/application";
import { listCodeHighlightThemes, listWechatThemePresets } from "@fafa/renderer-wechat";
import * as vscode from "vscode";
import { type ArticleTarget, injectPreviewCsp } from "./model.js";

interface PreviewEntry {
  target: ArticleTarget;
  build: BuildResult;
  panel: vscode.WebviewPanel;
}

interface PreviewActions {
  changeTheme: (target: ArticleTarget, reference: string) => Promise<BuildResult>;
  chooseTheme: (target: ArticleTarget) => Promise<BuildResult | undefined>;
  changeCodeTheme: (target: ArticleTarget, reference: string) => Promise<BuildResult>;
  chooseCodeTheme: (target: ArticleTarget) => Promise<BuildResult | undefined>;
  planDraft: (target: ArticleTarget) => Promise<string>;
  pushDraft: (target: ArticleTarget) => Promise<string>;
  revealSource: (target: ArticleTarget, line: number) => Promise<void>;
  reportError: (error: unknown) => void;
}

interface PreviewMessage {
  type?: unknown;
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

function previewHtml(build: BuildResult, webview: vscode.Webview, initialStatus = ""): string {
  const nonce = randomBytes(16).toString("hex");
  const presets = listWechatThemePresets();
  const themes = presets.some((preset) => preset.id === build.theme.reference)
    ? presets
    : [
        {
          id: build.theme.reference,
          name: `${build.theme.name}（当前）`,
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
  const codeThemeOptions = listCodeHighlightThemes()
    .map(
      (theme) =>
        `<option value="${escapeHtml(theme.id)}"${
          theme.id === build.codeTheme.id ? " selected" : ""
        }>${escapeHtml(theme.name)}</option>`,
    )
    .join("");
  const actions = `<aside class="fafa-preview-actions" aria-label="FaFa 预览操作">
  <section id="fafa-preview-menu" class="fafa-preview-menu" aria-label="FaFa 操作菜单" hidden>
    <header><strong>FaFa</strong><span>文章操作</span></header>
    <label class="fafa-preview-field"><span>文章主题</span><select id="fafa-theme" aria-label="文章主题">${options}<option value="__choose__">选择自定义 CSS…</option></select></label>
    <label class="fafa-preview-field"><span>代码高亮</span><select id="fafa-code-theme" aria-label="代码高亮主题">${codeThemeOptions}</select></label>
    <fieldset class="fafa-preview-device-picker">
      <legend>预览设备</legend>
      <div class="fafa-preview-device-options">
        <button type="button" data-fafa-device-option="desktop" aria-pressed="true">电脑</button>
        <button type="button" data-fafa-device-option="mobile" aria-pressed="false">手机</button>
      </div>
    </fieldset>
    <div class="fafa-preview-buttons">
      <button type="button" data-fafa-action="planDraft">草稿预检</button>
      <button type="button" class="fafa-primary" data-fafa-action="pushDraft">同步到公众号草稿</button>
    </div>
    <label class="fafa-preview-sync"><input id="fafa-sync-scroll" type="checkbox" checked><span>编辑器与预览同步滚动</span></label>
    <output id="fafa-preview-status" aria-live="polite">${escapeHtml(initialStatus)}</output>
  </section>
  <button id="fafa-preview-fab" class="fafa-preview-fab" type="button" aria-expanded="false" aria-controls="fafa-preview-menu" aria-label="打开 FaFa 操作菜单" title="FaFa 操作"><span aria-hidden="true">发</span></button>
</aside>`;
  const deviceFrameStart = `${actions}<div id="fafa-preview-stage" class="fafa-preview-stage"><div id="fafa-preview-device" class="fafa-preview-device" data-fafa-device="desktop" aria-label="电脑预览"><div class="fafa-preview-screen">`;
  const deviceFrameEnd = "</div></div></div>";
  const style = `<style>
body{min-height:100vh;background:#e9edf3!important}
.fafa-preview-stage{box-sizing:border-box;min-height:100vh;padding:32px 24px 56px;overflow:hidden}
.fafa-preview-device{position:relative;box-sizing:border-box;margin:0 auto;background:#fff;box-shadow:0 18px 56px rgba(15,23,42,.16);transition:width .22s ease,border-radius .22s ease,border-width .22s ease}
.fafa-preview-device[data-fafa-device="desktop"]{width:min(100%,920px);padding-top:28px;border:1px solid #d8dee8;border-radius:14px}
.fafa-preview-device[data-fafa-device="desktop"]::before{position:absolute;top:12px;left:17px;width:8px;height:8px;border-radius:50%;background:#ef6a5f;box-shadow:15px 0 #f3bd4e,30px 0 #61c454;content:""}
.fafa-preview-device[data-fafa-device="desktop"] .fafa-preview-screen{border-top:1px solid #e5e7eb}
.fafa-preview-device[data-fafa-device="desktop"] .shell{box-sizing:border-box;max-width:720px;margin:0 auto;padding:40px 48px;box-shadow:none}
.fafa-preview-device[data-fafa-device="mobile"]{width:min(390px,100%);border:8px solid #111827;border-radius:32px}
.fafa-preview-device[data-fafa-device="mobile"] .fafa-preview-screen{min-height:700px;overflow:hidden;border-radius:24px}
.fafa-preview-device[data-fafa-device="mobile"] .shell{box-sizing:border-box;max-width:none;margin:0;padding:20px;box-shadow:none}
.fafa-preview-actions{position:fixed;right:22px;bottom:22px;z-index:1000;color:#1f2937;font:12px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
.fafa-preview-menu{position:absolute;right:0;bottom:58px;width:min(320px,calc(100vw - 32px));padding:14px;border:1px solid #e5e7eb;border-radius:12px;background:rgba(255,255,255,.98);box-shadow:0 16px 42px rgba(15,23,42,.2);backdrop-filter:blur(12px)}
.fafa-preview-menu[hidden]{display:none}.fafa-preview-menu header{display:flex;align-items:baseline;gap:8px;margin-bottom:12px}.fafa-preview-menu header strong{font-size:15px}.fafa-preview-menu header span{color:#6b7280}
.fafa-preview-field{display:grid;gap:6px}.fafa-preview-field+.fafa-preview-field{margin-top:10px}.fafa-preview-field>span{color:#4b5563}.fafa-preview-field select{width:100%}
.fafa-preview-device-picker{margin:10px 0 0;padding:0;border:0}.fafa-preview-device-picker legend{margin-bottom:6px;padding:0;color:#4b5563}
.fafa-preview-device-options{display:grid;grid-template-columns:1fr 1fr;gap:6px}.fafa-preview-device-options button[aria-pressed="true"]{border-color:#2563eb;background:#eff6ff;color:#1d4ed8;font-weight:600}
.fafa-preview-buttons{display:grid;grid-template-columns:1fr 1.35fr;gap:8px;margin-top:10px}
.fafa-preview-menu button,.fafa-preview-menu select{height:34px;border:1px solid #d1d5db;border-radius:7px;background:#fff;color:#111827;font:inherit}
.fafa-preview-menu button{padding:0 10px;cursor:pointer}.fafa-preview-menu button:hover{background:#f3f4f6}.fafa-preview-menu button:disabled,.fafa-preview-menu select:disabled{cursor:wait;opacity:.55}
.fafa-preview-menu .fafa-primary{border-color:#2563eb;background:#2563eb;color:#fff}.fafa-preview-menu .fafa-primary:hover{background:#1d4ed8}
.fafa-preview-sync{display:flex;align-items:center;gap:7px;margin-top:12px;color:#4b5563;cursor:pointer}
#fafa-preview-status{display:block;min-height:17px;margin-top:8px;color:#4b5563}
.fafa-preview-fab{display:grid;width:48px;height:48px;margin-left:auto;padding:0;place-items:center;border:0;border-radius:50%;background:#2563eb;color:#fff;box-shadow:0 8px 24px rgba(37,99,235,.38);cursor:pointer;font:700 18px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;transition:transform .16s ease,box-shadow .16s ease}
.fafa-preview-fab:hover{transform:translateY(-1px);box-shadow:0 10px 28px rgba(37,99,235,.45)}.fafa-preview-fab:focus-visible{outline:3px solid rgba(37,99,235,.28);outline-offset:3px}.fafa-preview-fab.is-busy span{animation:fafa-pulse 1s ease-in-out infinite}
[data-fafa-line]{scroll-margin-top:16px}
@keyframes fafa-pulse{50%{opacity:.42}}
@media(max-width:480px){.fafa-preview-stage{padding:12px 12px 64px}.fafa-preview-actions{right:14px;bottom:14px}.fafa-preview-menu{width:calc(100vw - 28px)}.fafa-preview-device[data-fafa-device="desktop"] .shell{padding:24px 20px}}
</style>`;
  const script = `<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const previousState = vscode.getState() || {};
const theme = document.getElementById("fafa-theme");
const codeTheme = document.getElementById("fafa-code-theme");
const device = document.getElementById("fafa-preview-device");
const deviceOptions = [...document.querySelectorAll("[data-fafa-device-option]")];
const sync = document.getElementById("fafa-sync-scroll");
const status = document.getElementById("fafa-preview-status");
const menu = document.getElementById("fafa-preview-menu");
const menuToggle = document.getElementById("fafa-preview-fab");
const controls = [theme, codeTheme, ...document.querySelectorAll("[data-fafa-action]")];
sync.checked = previousState.syncScroll !== false;
let selectedDevice = previousState.device === "mobile" ? "mobile" : "desktop";
let programmaticScrollUntil = 0;
let scrollFrame = 0;

function setMenuOpen(open) {
  menu.hidden = !open;
  menuToggle.setAttribute("aria-expanded", String(open));
  menuToggle.setAttribute("aria-label", open ? "关闭 FaFa 操作菜单" : "打开 FaFa 操作菜单");
}

function setBusy(message) {
  status.textContent = message;
  menuToggle.classList.add("is-busy");
  menuToggle.setAttribute("aria-busy", "true");
  controls.forEach((control) => { control.disabled = true; });
}

function clearBusy(message, error) {
  status.textContent = message || "";
  status.style.color = error ? "#b91c1c" : "#4b5563";
  menuToggle.classList.remove("is-busy");
  menuToggle.removeAttribute("aria-busy");
  controls.forEach((control) => { control.disabled = false; });
}

function rememberState() {
  vscode.setState({ scrollY: window.scrollY, syncScroll: sync.checked, device: selectedDevice });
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
  device.setAttribute("aria-label", selectedDevice === "mobile" ? "手机预览" : "电脑预览");
  deviceOptions.forEach((option) => {
    option.setAttribute("aria-pressed", String(option.dataset.fafaDeviceOption === selectedDevice));
  });
  rememberState();
  if (anchor) requestAnimationFrame(() => anchor.scrollIntoView({ block: "start", behavior: "auto" }));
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
    setBusy("正在选择主题…");
    vscode.postMessage({ type: "chooseTheme" });
    return;
  }
  setBusy("正在切换主题…");
  vscode.postMessage({ type: "changeTheme", reference: theme.value });
});

codeTheme.addEventListener("change", () => {
  setBusy("正在切换代码高亮主题…");
  vscode.postMessage({ type: "changeCodeTheme", reference: codeTheme.value });
});

deviceOptions.forEach((option) => {
  option.addEventListener("click", () => {
    setDevice(option.dataset.fafaDeviceOption, true);
  });
});

document.querySelectorAll("[data-fafa-action]").forEach((button) => {
  button.addEventListener("click", () => {
    const action = button.dataset.fafaAction;
    setBusy(action === "pushDraft" ? "正在同步草稿…" : "正在执行草稿预检…");
    vscode.postMessage({ type: action });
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
  setDevice(selectedDevice, false);
  if (Number.isFinite(previousState.scrollY)) window.scrollTo(0, previousState.scrollY);
  setMenuOpen(Boolean(status.textContent.trim()));
  vscode.postMessage({ type: "ready" });
});
</script>`;

  const withStyle = build.previewHtml.replace("</head>", `${style}</head>`);
  const withFrame = withStyle.replace(/<body(?:\s[^>]*)?>/i, (body) => `${body}${deviceFrameStart}`);
  const interactive = withFrame.replace("</body>", `${deviceFrameEnd}${script}</body>`);
  return injectPreviewCsp(interactive, webview.cspSource, nonce);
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
        this.update(entry, `已切换为${entry.build.theme.name}`);
        return;
      }
      if (type === "chooseTheme") {
        const build = await this.actions.chooseTheme(entry.target);
        if (build) {
          entry.build = build;
          this.update(entry, `已切换为${build.theme.name}`);
        } else {
          await this.postMessage(entry, {
            type: "actionResult",
            message: "未更改主题",
            cancelled: "theme",
          });
        }
        return;
      }
      if (type === "changeCodeTheme" && typeof payload.reference === "string") {
        entry.build = await this.actions.changeCodeTheme(entry.target, payload.reference);
        this.update(entry, `代码高亮已切换为 ${entry.build.codeTheme.name}`);
        return;
      }
      if (type === "chooseCodeTheme") {
        const build = await this.actions.chooseCodeTheme(entry.target);
        if (build) {
          entry.build = build;
          this.update(entry, `代码高亮已切换为 ${build.codeTheme.name}`);
        } else {
          await this.postMessage(entry, {
            type: "actionResult",
            message: "未更改代码高亮主题",
            cancelled: "codeTheme",
          });
        }
        return;
      }
      if (type === "planDraft") {
        const result = await this.actions.planDraft(entry.target);
        await this.postMessage(entry, { type: "actionResult", message: result });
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
