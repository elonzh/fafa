import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

vi.mock("vscode", () => ({
  env: { language: "en" },
}));

import { type PreviewDocumentBuild, previewHtml } from "../preview.js";

const build: PreviewDocumentBuild = {
  previewHtml:
    '<!doctype html><html><head></head><body><main class="shell"><article class="fafa-article" style="color: #112233">Article</article></main></body></html>',
  theme: {
    reference: "default",
    name: "Default",
    description: "Default article theme",
  },
  codeTheme: {
    id: "github-light",
    name: "GitHub Light",
  },
  metadata: {
    imageCaption: "alt-first",
  },
};

type Listener = (event?: Record<string, unknown>) => void;

class FakeElement {
  readonly attributes: Record<string, string> = {};
  readonly classList = {
    add: (_name: string) => undefined,
    remove: (_name: string) => undefined,
  };
  readonly dataset: Record<string, string> = {};
  readonly listeners = new Map<string, Listener>();
  readonly style: Record<string, string> = {};
  checked = false;
  disabled = false;
  hidden = false;
  textContent = "";
  value = "";

  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }

  removeAttribute(name: string): void {
    delete this.attributes[name];
  }

  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, listener);
  }

  click(): void {
    this.listeners.get("click")?.({ target: this });
  }

  contains(): boolean {
    return false;
  }

  focus(): void {}

  getBoundingClientRect(): { top: number } {
    return { top: 0 };
  }

  scrollIntoView(): void {}
}

function executePreviewScript(
  html: string,
  previousState: Record<string, unknown>,
): {
  dayButton: FakeElement;
  dispatchWindowMessage: (message: Record<string, unknown>) => void;
  documentElement: FakeElement;
  exportButton: FakeElement;
  hostMessages: unknown[];
  nightButton: FakeElement;
  savedState: () => Record<string, unknown>;
  status: FakeElement;
} {
  const script = html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/u)?.[1];
  if (!script) throw new Error("Preview script was not generated");

  const documentElement = new FakeElement();
  documentElement.dataset.fafaAppearance = "day";
  const theme = new FakeElement();
  const codeTheme = new FakeElement();
  const imageCaption = new FakeElement();
  const device = new FakeElement();
  const desktopButton = new FakeElement();
  desktopButton.dataset.fafaDeviceOption = "desktop";
  const mobileButton = new FakeElement();
  mobileButton.dataset.fafaDeviceOption = "mobile";
  const dayButton = new FakeElement();
  dayButton.dataset.fafaAppearanceOption = "day";
  const nightButton = new FakeElement();
  nightButton.dataset.fafaAppearanceOption = "night";
  const sync = new FakeElement();
  const status = new FakeElement();
  const menu = new FakeElement();
  menu.hidden = true;
  const menuToggle = new FakeElement();
  const actionContainer = new FakeElement();
  const exportButton = new FakeElement();
  exportButton.dataset.fafaAction = "exportArticle";
  const elements = new Map<string, FakeElement>([
    ["fafa-theme", theme],
    ["fafa-code-theme", codeTheme],
    ["fafa-image-caption", imageCaption],
    ["fafa-preview-device", device],
    ["fafa-sync-scroll", sync],
    ["fafa-preview-status", status],
    ["fafa-preview-menu", menu],
    ["fafa-preview-fab", menuToggle],
  ]);
  const hostMessages: unknown[] = [];
  let savedState = previousState;
  const document = {
    documentElement,
    getElementById: (id: string) => elements.get(id),
    querySelectorAll: (selector: string) => {
      if (selector === "[data-fafa-device-option]") return [desktopButton, mobileButton];
      if (selector === "[data-fafa-appearance-option]") return [dayButton, nightButton];
      if (selector === "[data-fafa-action]") return [exportButton];
      return [];
    },
    querySelector: (selector: string) => (selector === ".fafa-preview-actions" ? actionContainer : undefined),
    addEventListener: (_type: string, _listener: Listener) => undefined,
  };
  const windowListeners = new Map<string, Listener>();
  const window = {
    scrollY: 48,
    addEventListener: (type: string, listener: Listener) => {
      windowListeners.set(type, listener);
    },
    scrollTo: (_x: number, _y: number) => undefined,
  };

  runInNewContext(script, {
    acquireVsCodeApi: () => ({
      getState: () => previousState,
      setState: (state: Record<string, unknown>) => {
        savedState = state;
      },
      postMessage: (message: unknown) => {
        hostMessages.push(message);
      },
    }),
    document,
    window,
    requestAnimationFrame: (callback: () => void) => {
      callback();
      return 1;
    },
  });

  return {
    dayButton,
    dispatchWindowMessage: (message) => {
      windowListeners.get("message")?.({ data: message });
    },
    documentElement,
    exportButton,
    hostMessages,
    nightButton,
    savedState: () => savedState,
    status,
  };
}

describe("VS Code preview appearance", () => {
  it("renders accessible day and night environment controls without altering article colors", () => {
    const html = previewHtml(build, { cspSource: "vscode-webview://preview" });

    expect(html).toContain('data-fafa-appearance="day"');
    expect(html).toContain("<legend>Display mode</legend>");
    expect(html).toContain('data-fafa-appearance-option="day" aria-pressed="true">Day</button>');
    expect(html).toContain('data-fafa-appearance-option="night" aria-pressed="false">Night</button>');
    expect(html).toContain('html[data-fafa-appearance="night"] .fafa-preview-viewport');
    expect(html).toContain('html[data-fafa-appearance="night"] .fafa-preview-viewport{background:#191919}');
    expect(html).toContain(
      'html[data-fafa-appearance="night"] .fafa-preview-viewport .shell{background:#fff}',
    );
    expect(html).not.toContain(
      'html[data-fafa-appearance="night"] .fafa-preview-viewport,html[data-fafa-appearance="night"] .fafa-preview-viewport .shell{background:#191919}',
    );
    expect(html).toContain('class="fafa-article" style="color: #112233"');
    expect(html).not.toMatch(/filter\s*:\s*invert/iu);
  });

  it("provides high-contrast keyboard focus styles for night preview controls", () => {
    const html = previewHtml(build, { cspSource: "vscode-webview://preview" });

    expect(html).toContain('html[data-fafa-appearance="night"] .fafa-preview-fab:focus-visible');
    expect(html).toContain('html[data-fafa-appearance="night"] .fafa-preview-menu button:focus-visible');
    expect(html).toContain('html[data-fafa-appearance="night"] .fafa-preview-menu select:focus-visible');
    expect(html).toContain('html[data-fafa-appearance="night"] .fafa-preview-sync input:focus-visible');
    expect(html).toContain("outline:3px solid #93c5fd");
  });

  it("restores and persists the panel appearance without messaging the extension host", () => {
    const html = previewHtml(build, { cspSource: "vscode-webview://preview" });
    const runtime = executePreviewScript(html, {
      appearance: "night",
      device: "mobile",
      syncScroll: true,
    });

    expect(runtime.documentElement.dataset.fafaAppearance).toBe("night");
    expect(runtime.nightButton.attributes["aria-pressed"]).toBe("true");
    expect(runtime.dayButton.attributes["aria-pressed"]).toBe("false");

    runtime.dayButton.click();

    expect(runtime.documentElement.dataset.fafaAppearance).toBe("day");
    expect(runtime.savedState()).toMatchObject({
      appearance: "day",
      device: "mobile",
      syncScroll: true,
    });
    expect(runtime.hostMessages).toEqual([{ type: "ready" }]);
  });

  it("uses a semantic status state that remains themeable in night mode", () => {
    const html = previewHtml(build, { cspSource: "vscode-webview://preview" });
    const runtime = executePreviewScript(html, { appearance: "night" });

    runtime.dispatchWindowMessage({
      type: "actionResult",
      message: "Export failed",
      error: true,
    });

    expect(runtime.status.textContent).toBe("Export failed");
    expect(runtime.status.dataset.fafaStatus).toBe("error");
    expect(html).toContain(
      'html[data-fafa-appearance="night"] #fafa-preview-status[data-fafa-status="error"]',
    );
  });

  it("sends the current preview appearance with an export action", () => {
    const html = previewHtml(build, { cspSource: "vscode-webview://preview" });
    const runtime = executePreviewScript(html, { appearance: "night" });

    runtime.exportButton.click();

    expect(runtime.hostMessages).toEqual([{ type: "ready" }, { type: "exportArticle", appearance: "night" }]);
  });
});
