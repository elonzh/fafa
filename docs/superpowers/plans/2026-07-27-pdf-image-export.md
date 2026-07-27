# PDF 与图片导出实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 FaFa CLI 与 VS Code 扩展复用共享应用层，把文章安全导出为 HTML、PDF 或 PNG。

**Architecture:** `packages/exporter` 负责自包含导出文档、浏览器运行时管理和
HTML-to-PDF/PNG；`FaFaService` 只把现有无源码标记构建结果交给它。CLI 与 VS Code 仅负责
选择文章、格式、浏览器路径和输出位置。

**Tech Stack:** TypeScript、Playwright Core、Commander、VS Code Extension API、Vitest、
Tsup、Oxc。

## Global Constraints

- Markdown 与本地素材仍是内容权威来源，导出不得反向修改源文稿。
- CLI 与 VS Code 必须复用 `packages/application`，不得自行解析或渲染 Markdown。
- Chromium 不得进入 VSIX、npm 包、仓库或 GitHub Release；下载只能由用户明确触发。
- PDF/PNG 导出使用空白浏览器上下文、保留沙箱并阻止 HTTP/HTTPS 请求。
- 导出文档不得包含 Webview 操作、同步脚本、设备外壳或 `data-fafa-line`。
- 一次性格式、宽度和纸张选项不得写入 front matter 或项目配置。
- 软件界面和公开文档完整支持 `zh-CN` 与 `en`。
- 测试不得下载浏览器、访问真实公众号或依赖本地残留的构建产物。
- 每个独立功能点通过 prek 和受影响检查后，以中文 Conventional Commit 和完整正文提交。

---

### Task 1: 共享导出文档与浏览器运行时

**Files:**

- Create: `packages/exporter/package.json`
- Create: `packages/exporter/tsconfig.json`
- Create: `packages/exporter/src/document.ts`
- Create: `packages/exporter/src/browser-runtime.ts`
- Create: `packages/exporter/src/index.ts`
- Create: `packages/exporter/src/__tests__/document.test.ts`
- Create: `packages/exporter/src/__tests__/browser-runtime.test.ts`
- Modify: `packages/domain/src/index.ts`
- Modify: `packages/application/package.json`
- Modify: `packages/application/src/index.ts`
- Modify: `packages/application/src/__tests__/index.test.ts`
- Modify: `pnpm-workspace.yaml`
- Modify: `pnpm-lock.yaml`
- Modify: `AGENTS.md`

**Interfaces:**

- Produces: `EXPORT_FORMATS`、`ExportFormat`、`ExportDocumentOptions`、
  `ArticleExportResult`、`BrowserRuntimeStatus`、`inspectBrowserRuntime()`、
  `installBrowserRuntime()` 和 `exportDocument()`.
- Produces: `FaFaService.exportArticle(article, options)`、`inspectExportBrowser(options)` 和
  `installExportBrowser(options)`.

- [ ] **Step 1: 编写导出文档失败测试**

测试用固定标题、正文和宽度调用 `createExportDocument()`，断言结果包含 UTF-8 viewport、
白色无外壳页面、A4 `@page`、正文和 `data:` 图片，同时不包含 `data-fafa-line`、
`fafa-preview-fab` 或脚本。当前模块不存在，测试应以导入失败结束。

- [ ] **Step 2: 运行文档测试并确认 RED**

Run: `pnpm exec vitest run packages/exporter/src/__tests__/document.test.ts`

Expected: FAIL，错误指出 `../document.js` 不存在。

- [ ] **Step 3: 实现纯函数导出文档**

`createExportDocument({ title, articleHtml, width })` 转义标题，移除
`data-fafa-line="..."`，生成无 Webview UI 的完整 HTML。宽度限制只写入导出文档样式。

- [ ] **Step 4: 编写运行时发现与安装失败测试**

使用临时目录和注入的 `probeChannel`、`runInstaller`：

- 显式可执行文件优先于 managed manifest。
- 匹配 Playwright 版本、平台和架构的 manifest 优先于系统 `chrome`。
- 失效 manifest 回退到 `chrome`、`msedge`，全部失败返回 `missing`。
- 安装器只在调用时运行，写入 `<home>/browsers/manifest.json`，且传递自定义
  `PLAYWRIGHT_BROWSERS_PATH` 给子进程。

- [ ] **Step 5: 运行运行时测试并确认 RED**

Run: `pnpm exec vitest run packages/exporter/src/__tests__/browser-runtime.test.ts`

Expected: FAIL，错误指出 `../browser-runtime.js` 不存在。

- [ ] **Step 6: 实现浏览器运行时**

运行时表示为显式/managed `executablePath` 或系统 `chrome|msedge` channel。manifest 使用
原子写入；安装子进程运行当前 `playwright-core/cli.js install chromium-headless-shell`，
然后在同一浏览器目录解析可执行路径。父进程不修改 `process.env`。

- [ ] **Step 7: 编写 PDF/PNG 调度失败测试**

注入最小浏览器适配器，断言 HTML 不启动浏览器，PDF 使用 `printBackground: true`、
`format: "A4"`，PNG 使用默认宽度 390、DPR 2 与 `fullPage: true`，每个浏览器分支都在成功
或异常时关闭上下文和浏览器。

- [ ] **Step 8: 实现导出调度和应用集成**

`FaFaService.exportArticle()` 调用现有 `build()` 一次，用 `build.artifact.html` 生成清洁
文档，并返回 bytes、MIME、扩展名、build hash 和浏览器来源。新增错误码
`BROWSER_NOT_FOUND`、`BROWSER_INSTALL_FAILED`、`EXPORT_FAILED`。

- [ ] **Step 9: 运行共享包验证**

Run: `pnpm exec vitest run packages/exporter/src/__tests__ packages/application/src/__tests__/index.test.ts`

Run: `pnpm --filter @fafa/exporter typecheck`

Run: `pnpm --filter @fafa/application typecheck`

Run: `pnpm --filter @fafa/application... build`

Expected: 全部 PASS。

- [ ] **Step 10: 提交共享导出能力**

提交 `feat(export): 增加共享 PDF 与图片导出能力`，正文列出运行时优先级、用户触发安装、
TDD 命令与结果。

### Task 2: CLI 导出与浏览器管理

**Files:**

- Create: `apps/cli/src/commands/export.ts`
- Create: `apps/cli/src/commands/browser.ts`
- Modify: `apps/cli/src/program.ts`
- Modify: `apps/cli/src/i18n.ts`
- Modify: `apps/cli/src/io.ts`
- Modify: `apps/cli/src/__tests__/index.test.ts`
- Modify: `apps/cli/src/__tests__/i18n.test.ts`
- Modify: `apps/cli/package.json`
- Modify: `apps/docs/docs/reference/cli.md`
- Modify: `apps/docs/i18n/en/docusaurus-plugin-content-docs/current/reference/cli.md`
- Modify: `skills/fafa/SKILL.md`

**Interfaces:**

- Consumes: Task 1 的 `FaFaService.exportArticle()`、`inspectExportBrowser()` 和
  `installExportBrowser()`.
- Produces: 稳定命令 `export`、`browser.status`、`browser.install`.

- [ ] **Step 1: 编写 CLI 失败测试**

覆盖：

```text
fafa --json export content/hello.md --format html
fafa --json export content/hello.md --format pdf --out article.pdf --browser-path /browser
fafa --json export content/hello.md --format png --width 430
fafa --json browser status
```

断言 HTML 默认写入 `.fafa/exports/hello.html`，JSON 包含 `format`、`output` 和
`buildHash`；非法格式与小于 240 或大于 2000 的 PNG 宽度退出 2。浏览器安装通过注入共享
层测试，普通 CLI 测试不下载浏览器。

- [ ] **Step 2: 运行 CLI 测试并确认 RED**

Run: `pnpm exec vitest run apps/cli/src/__tests__/index.test.ts apps/cli/src/__tests__/i18n.test.ts`

Expected: FAIL，错误为未知 `export` 或 `browser` 命令。

- [ ] **Step 3: 实现命令、翻译和错误映射**

新增独立命令模块，保持 `render` 的现有协议不变。HTML 不要求浏览器；PDF/PNG 将
`--browser-path` 传给共享应用层。成功后由 CLI 创建父目录并写入返回 bytes。

- [ ] **Step 4: 更新 CLI 双语文档与 FaFa Skill**

文档说明格式、默认路径、浏览器优先级、显式安装和“不捆绑、不自动下载”。Skill 在导出工作
流中先运行 `check`，浏览器缺失时只执行用户明确要求的 `browser install`。

- [ ] **Step 5: 运行 CLI 与文档验证**

Run: `pnpm --filter @fafa/cli typecheck`

Run: `pnpm exec vitest run apps/cli/src/__tests__ scripts/__tests__/documentation.test.ts`

Run: `pnpm --filter @fafa/cli... build`

Run: `prek run --all-files`

Expected: 全部 PASS。

- [ ] **Step 6: 提交 CLI 功能**

提交 `feat(cli): 支持导出 HTML PDF 和 PNG`，正文列出命令协议、运行时管理、文档和验证。

### Task 3: VS Code 导出、菜单和打包

**Files:**

- Create: `apps/vscode/src/export.ts`
- Create: `apps/vscode/src/__tests__/export.test.ts`
- Modify: `apps/vscode/src/extension.ts`
- Modify: `apps/vscode/src/workspace.ts`
- Modify: `apps/vscode/src/preview.ts`
- Modify: `apps/vscode/src/i18n.ts`
- Modify: `apps/vscode/src/__tests__/i18n.test.ts`
- Modify: `apps/vscode/package.json`
- Modify: `apps/vscode/package.nls.json`
- Modify: `apps/vscode/package.nls.zh-cn.json`
- Modify: `apps/vscode/tsup.config.ts`
- Modify: `apps/vscode/scripts/package.mjs`
- Modify: `apps/vscode/scripts/verify-package.mjs`
- Modify: `apps/vscode/README.md`
- Modify: `apps/docs/docs/guide/vscode.md`
- Modify: `apps/docs/i18n/en/docusaurus-plugin-content-docs/current/guide/vscode.md`

**Interfaces:**

- Consumes: Task 1 的 application API 和 Task 2 已确定的格式 ID。
- Produces: `fafa.exportArticle`、`fafa.installExportBrowser` 与
  `fafa.browserPath` 用户设置。

- [ ] **Step 1: 编写 VS Code 导出协调失败测试**

对 `exportFilename()`、`exportQuickPickItems()` 和 `defaultExportUri()` 使用纯函数测试，断言
中英文格式标签、正确扩展名和文章目录默认位置。模块不存在时测试失败。

- [ ] **Step 2: 运行 VS Code 测试并确认 RED**

Run: `pnpm exec vitest run apps/vscode/src/__tests__/export.test.ts apps/vscode/src/__tests__/i18n.test.ts`

Expected: FAIL，错误指出 `../export.js` 不存在。

- [ ] **Step 3: 实现命令和预览菜单**

受信任工作区中选择格式，调用保存对话框，然后通过 `FaFaWorkspace` 和 application API
生成 bytes，最后使用 `vscode.workspace.fs.writeFile()`。预览悬浮菜单发送 `exportArticle`
消息；右键入口调用同一命令。浏览器缺失时提供安装命令或打开 `fafa.browserPath` 设置。

- [ ] **Step 4: 更新清单、本地化和 VSIX 打包**

两份 NLS 增加相同键；所有文章右键贡献点和 Webview 菜单加入导出命令。Tsup 将
`playwright-core` 保持 external，打包脚本只复制其 JavaScript 包。验证脚本检查导出命令、
菜单、Playwright Core 可加载，并拒绝 VSIX 中出现 Chromium 可执行文件或
`.local-browsers`。

- [ ] **Step 5: 更新双语 VS Code 文档**

说明三种格式、默认 PNG 宽度、保存流程、`fafa.browserPath`、可选浏览器安装及其用户目录，
并明确导出不调用微信公众号。

- [ ] **Step 6: 运行 VS Code 验证**

Run: `pnpm exec vitest run apps/vscode/src/__tests__ scripts/__tests__/documentation.test.ts`

Run: `pnpm --filter fafa-vscode typecheck`

Run: `task vscode:verify`

Run: `prek run --all-files`

Expected: 全部 PASS，VSIX 不含浏览器二进制。

- [ ] **Step 7: 提交 VS Code 功能**

提交 `feat(vscode): 支持导出 PDF 与 PNG 长图`，正文列出 UI、浏览器缺失流程、打包边界和
验证。

### Task 4: 真实导出、全库验证与审查

**Files:**

- Modify if findings require: files introduced or touched by Tasks 1-3

**Interfaces:**

- Consumes: 全部已提交功能。
- Produces: 可复现的本机导出证据和审查通过的最终分支。

- [ ] **Step 1: 使用系统浏览器实际导出**

以仓库示例文章运行 HTML、PDF 和 PNG 导出。断言 HTML 不含 `data-fafa-line`，PDF 前五字节
为 `%PDF-`，PNG 可由 Sharp 解码且宽度为 780 像素。

- [ ] **Step 2: 运行完整验证**

Run: `pnpm check`

Run: `task vscode:verify`

Run: `prek run --all-files`

Expected: 全部 PASS，普通测试不下载浏览器、不访问微信公众号。

- [ ] **Step 3: 请求全分支代码审查**

审查范围从设计提交前的基线到当前 HEAD；检查共享边界、安全隔离、浏览器下载授权、
跨平台路径、资源关闭、稳定协议、双语覆盖和 VSIX 内容。

- [ ] **Step 4: 修复 Critical 或 Important 发现并重新验证**

每项修复先增加能复现问题的失败测试，再实现最小修复；重新运行覆盖测试、`pnpm check`、
`task vscode:verify` 和 `prek run --all-files`。若产生代码改动，使用独立
`fix(export): <中文说明>` 提交。
