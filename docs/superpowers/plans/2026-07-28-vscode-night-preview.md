# VS Code Night Preview Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 VS Code 交互预览中增加面板级日间/夜间切换，用深色阅读环境暴露文章主题的夜间可读性问题。

**Architecture:** 继续由 `apps/vscode/src/preview.ts` 为 `BuildResult.previewHtml` 注入预览专用控件、样式和脚本。显示模式与已有设备宽度、同步滚动状态一起保存在 Webview state；夜间模式只改变预览画布、`.shell` 和 FaFa 控件，不覆盖文章主题产生的颜色。

**Tech Stack:** TypeScript、VS Code Webview API、Vitest、Node.js `vm`、Docusaurus、Prek。

## Global Constraints

- 夜间预览是诊断工具，不宣称精确复刻微信客户端颜色转换算法。
- 默认日间；只允许稳定状态 ID `day` 和 `night`。
- 状态只写入当前 Webview `getState()` / `setState()`，不得写入 front matter、项目配置、`.fafa/`、工作区设置或用户设置。
- 文章主题的文字色、背景色、边框色、代码色、图片、Mermaid 和 LaTeX 静态图片不得被强制覆盖或反色。
- CLI、共享 renderer、application、HTML/PDF/PNG 导出和微信公众号草稿 HTML 不得感知预览显示模式。
- 界面与公开文档同时支持 `zh-CN` 和 `en`。

---

### Task 1: 增加可测试的夜间预览交互

**Files:**

- Create: `apps/vscode/src/__tests__/preview.test.ts`
- Modify: `apps/vscode/src/preview.ts`
- Modify: `apps/vscode/src/i18n.ts`
- Modify: `apps/vscode/src/__tests__/i18n.test.ts`
- Modify: `apps/vscode/scripts/verify-package.mjs`
- Modify: `apps/vscode/README.md`
- Modify: `apps/docs/docs/guide/vscode.md`
- Modify: `apps/docs/i18n/en/docusaurus-plugin-content-docs/current/guide/vscode.md`
- Modify: `AGENTS.md`

**Interfaces:**

- Consumes: `BuildResult.previewHtml`、`vscode.Webview.cspSource`、`acquireVsCodeApi().getState()/setState()`。
- Produces: `PreviewDocumentBuild`、导出的 `previewHtml(build, webview, initialStatus?)`、面板状态字段 `appearance: "day" | "night"`、DOM 属性 `data-fafa-appearance` 与 `data-fafa-appearance-option`。

- [x] **Step 1: 编写真实预览文档失败测试**

在 `apps/vscode/src/__tests__/preview.test.ts` 中模拟最小 VS Code 模块，使用完整的 `PreviewDocumentBuild` 输入调用真实 `previewHtml()`。断言生成文档包含双语可访问控件、默认 `day` 根属性和仅作用于预览容器的夜间选择器：

```ts
expect(html).toContain('data-fafa-appearance="day"');
expect(html).toContain('data-fafa-appearance-option="day"');
expect(html).toContain('data-fafa-appearance-option="night"');
expect(html).toContain('html[data-fafa-appearance="night"] .fafa-preview-viewport');
expect(html).not.toContain("filter:invert");
```

提取 nonce script 后用 `node:vm` 和可记录监听器的轻量 DOM fake 执行真实脚本：

```ts
const runtime = runPreviewScript(html, { appearance: "night", device: "mobile" });
expect(runtime.document.documentElement.dataset.fafaAppearance).toBe("night");
expect(runtime.nightButton.attributes["aria-pressed"]).toBe("true");

runtime.dayButton.click();
expect(runtime.document.documentElement.dataset.fafaAppearance).toBe("day");
expect(runtime.savedState).toMatchObject({ appearance: "day", device: "mobile" });
expect(runtime.hostMessages).toEqual([{ type: "ready" }]);
```

该测试应能捕获以下生产缺陷：缺少控件、未恢复夜间状态、点击后未更新状态、切换向扩展宿主发送消息、使用整页反色。

- [x] **Step 2: 运行测试并确认 RED**

Run:

```bash
pnpm vitest run apps/vscode/src/__tests__/preview.test.ts
```

Expected: FAIL，因为 `previewHtml` 尚未导出且生成文档没有显示模式控件和状态。

- [x] **Step 3: 让预览 HTML 生成器具有窄接口**

在 `apps/vscode/src/preview.ts` 中新增只包含生成文档所需字段的接口，并导出实际生成器；`BuildResult` 必须结构兼容该接口：

```ts
export interface PreviewDocumentBuild {
  previewHtml: BuildResult["previewHtml"];
  theme: Pick<BuildResult["theme"], "reference" | "name" | "description">;
  codeTheme: Pick<BuildResult["codeTheme"], "id" | "name">;
  metadata: Pick<BuildResult["metadata"], "imageCaption">;
}

export function previewHtml(
  build: PreviewDocumentBuild,
  webview: Pick<vscode.Webview, "cspSource">,
  initialStatus = "",
): string {
  // 继续生成当前生产 Webview 文档
}
```

不要复制第二套预览生成逻辑；`PreviewManager.update()` 继续调用这一函数。

- [x] **Step 4: 实现双语控件与预览专用夜间样式**

在中英文资源中增加稳定键：

```ts
"preview.appearance": "Display mode",
"preview.day": "Day",
"preview.night": "Night",
```

```ts
"preview.appearance": "显示模式",
"preview.day": "日间",
"preview.night": "夜间",
```

在悬浮菜单中加入带 `legend` 和 `aria-pressed` 的两按钮选择器。根文档默认包含
`data-fafa-appearance="day"`。夜间选择器只修改宿主环境：

```css
html[data-fafa-appearance="night"],
html[data-fafa-appearance="night"] body,
html[data-fafa-appearance="night"] .fafa-preview-stage {
  background: #111827;
  color-scheme: dark;
}

html[data-fafa-appearance="night"] .fafa-preview-viewport {
  background: #191919;
}

html[data-fafa-appearance="night"] .fafa-preview-viewport .shell {
  background: #fff;
}
```

为悬浮菜单、按钮、选择框、状态文字和激活按钮补充可读的深色样式。不得添加针对
`.fafa-article` 内容颜色的 `!important` 规则，不得使用 `filter: invert()`。

- [x] **Step 5: 实现面板状态恢复和切换**

在现有脚本中扩展状态：

```js
const appearanceOptions = [...document.querySelectorAll("[data-fafa-appearance-option]")];
let selectedAppearance = previousState.appearance === "night" ? "night" : "day";

function rememberState() {
  vscode.setState({
    scrollY: window.scrollY,
    syncScroll: sync.checked,
    device: selectedDevice,
    appearance: selectedAppearance,
  });
}

function setAppearance(nextAppearance) {
  selectedAppearance = nextAppearance === "night" ? "night" : "day";
  document.documentElement.dataset.fafaAppearance = selectedAppearance;
  appearanceOptions.forEach((option) => {
    option.setAttribute("aria-pressed", String(option.dataset.fafaAppearanceOption === selectedAppearance));
  });
  rememberState();
}
```

点击监听器只调用 `setAppearance()`，不调用 `vscode.postMessage()`；初始化时恢复保存值。

- [x] **Step 6: 运行聚焦测试并确认 GREEN**

Run:

```bash
pnpm vitest run apps/vscode/src/__tests__/preview.test.ts apps/vscode/src/__tests__/i18n.test.ts
pnpm --filter fafa-vscode typecheck
```

Expected: 新增预览行为和中英文文案测试全部 PASS，VS Code 类型检查 PASS。

- [x] **Step 7: 更新长期规则、公开文档与 VSIX 契约**

在 `AGENTS.md` 记录：显示模式是当前预览面板状态；不得进入内容、配置、导出或微信 HTML；夜间诊断不得自动覆盖文章主题颜色或反色图片。

中英文 VS Code 指南与 README 说明：

- 日间为默认值；
- 夜间只改变深色阅读环境并保留主题颜色，用于发现可读性问题；
- 选择按当前预览面板保留；
- 不等同于精确模拟微信客户端，不影响导出或草稿。

在 `apps/vscode/scripts/verify-package.mjs` 的真实 bundle 断言中加入
`data-fafa-appearance-option` 和 `data-fafa-appearance`，继续保留无浏览器二进制与清洁导出断言。

- [x] **Step 8: 运行完整验证**

Run:

```bash
CI=true pnpm check
CI=true task vscode:verify
CI=true prek run --all-files
git diff --check
```

Expected: 全部退出码 0；Vitest 包含新增预览测试；VSIX 验证确认夜间交互进入打包扩展。

- [x] **Step 9: 创建功能提交**

```bash
git add \
  AGENTS.md \
  apps/vscode/src/preview.ts \
  apps/vscode/src/i18n.ts \
  apps/vscode/src/__tests__/preview.test.ts \
  apps/vscode/src/__tests__/i18n.test.ts \
  apps/vscode/scripts/verify-package.mjs \
  apps/vscode/README.md \
  apps/docs/docs/guide/vscode.md \
  apps/docs/i18n/en/docusaurus-plugin-content-docs/current/guide/vscode.md \
  docs/superpowers/plans/2026-07-28-vscode-night-preview.md

git commit -m "feat(vscode): 支持夜间预览诊断模式" \
  -m "变更：
- 在预览悬浮菜单增加日间与夜间切换，并把选择限制在当前 Webview 状态。
- 夜间模式只改变阅读环境和 FaFa 控件，保留主题颜色与静态图片以暴露可读性问题。
- 补充真实脚本行为测试、双语文档、VSIX 契约和长期规则。

验证：
- CI=true pnpm check。
- CI=true task vscode:verify。
- CI=true prek run --all-files。"
```
