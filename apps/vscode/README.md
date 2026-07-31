# 发发 FaFa for VS Code

在 VS Code 中直接管理当前打开目录里的 FaFa 源文稿：编辑 Markdown、查看 Problems 校验结果、预览微信公众号 HTML，并在无副作用预检和明确确认后创建或更新公众号草稿。

扩展会跟随 VS Code 的 Display Language，在简体中文和英文之间切换命令、视图、设置说明、通知以及预览悬浮菜单。

扩展不维护单独的内容库或最近项目列表。单目录窗口直接以该目录为根；多根工作区以各 workspace folder 为根。只有工作区目录根部的 `fafa.config.yaml` 生效，不递归发现嵌套项目。

## 使用方式

1. 用 VS Code 打开一个目录或多根工作区；尚未配置时运行“FaFa: 初始化当前工作区目录”。
2. 在活动栏打开“发发 FaFa”。
3. 从“源文稿”视图打开文稿，在编辑器标题栏或右键菜单中校验、设置文章主题、选择 Shiki 代码高亮主题、设置图片图注或打开预览；多根工作区会按文件夹分组。
4. 在“公众号账号”视图添加并探测账号。
5. 点击预览右下角的 FaFa 悬浮按钮切换电脑自适应或手机 390px 预览宽度、日间或夜间显示模式、文章主题、代码高亮主题和图片图注，执行草稿投递预检，确认计划后再同步到公众号草稿箱。

## 导出 HTML、PDF 和 PNG

文章树、资源管理器、Markdown 编辑器和预览 Webview 的右键菜单，以及预览悬浮菜单，都复用“FaFa: 导出当前源文稿”命令。普通入口选择 HTML、PDF 或 PNG 后再选择日间或夜间显示模式；预览悬浮菜单直接沿用当前预览显示模式。随后扩展会打开保存对话框，默认文件名使用文章 ID，夜间模式附加 `-night`，并统一处理跨平台非法字符与 Windows 保留名；默认位置是源文稿所在目录，确认路径后才构建并通过 VS Code 文件系统 API 写入文件。

- HTML 是自包含文档，不需要浏览器。
- PDF 使用 A4 纸张并保留背景。
- PNG 是完整长图，默认宽 390 CSS px、设备像素比为 2，因此默认输出宽度为 780 像素。

PDF 和 PNG 需要兼容的 Chromium 浏览器。扩展依次使用用户设置 `fafa.browserPath` 指向的 Chrome、Edge 或 Chromium 可执行文件、与当前 Playwright Core 匹配的 FaFa 受管理运行时，以及系统 Chrome 或 Edge stable channel。VSIX 只包含 `playwright-core` JavaScript 包，不捆绑 Chromium，也不会在激活或导出时自动下载。

缺少浏览器时，扩展只提供两个明确操作：运行“FaFa: 安装导出浏览器”，或打开 `fafa.browserPath` 设置。只有用户选择安装后，匹配版本的 Chromium Headless Shell 才会下载到 `<FAFA_HOME>/browsers/`；该目录不在项目 `.fafa/` 中。安装完成或打开设置后请重新执行导出，扩展不会同时报告旧的浏览器缺失错误。导出要求受信任工作区，但不会调用微信公众号、草稿预检或远端素材接口，也不会从 Webview DOM 截图。

预览默认使用电脑自适应宽度和日间显示，不限制正文最大宽度；切换到手机模式时只把正文区域限制为 390px，不绘制额外设备外壳。夜间诊断把外层画布和 FaFa 控件切换为深色，内容面保持浅色，并保留文章主题本身的文字、背景、代码和图片颜色；这样既能检查深色编辑环境中的整体阅读感，也不会把透明浅色主题变成低对比度黑底。它不精确模拟特定版本微信客户端的颜色转换算法。宽度和显示模式按当前预览面板保留，不会写入源文稿、项目配置或公众号 HTML；只有从预览明确发起导出时，当前预览显示模式才作为一次性参数传给共享导出层。预览与 Markdown 编辑器默认双向同步滚动，可在悬浮菜单中临时关闭。选择的文章主题、代码高亮主题和图片图注会分别写入源文稿的 `theme`、`codeTheme` 与 `imageCaption` front matter。图注支持 title 优先、alt 优先、仅 title、仅 alt、文件名和不显示；带语言标识的围栏代码由 Shiki 高亮，`$...$` 与 `$$...$$` LaTeX 公式由 MathJax 转为静态图片，`mermaid` 围栏也会在构建阶段转为静态图片。正式投递 HTML 不包含预览使用的显示模式、宽度限制、源码行标记或运行时脚本。

扩展与 FaFa CLI 共享内容格式、用户配置和 `.fafa/state.json`。扩展不会正式发布文章；最终发布必须在微信公众号后台人工完成。

开发仓库中可直接按 F5 启动 Extension Development Host；预启动任务会构建扩展，并自动打开 `examples/getting-started` 工作区目录。

---

## English

FaFa manages Markdown source documents in the currently open folder or multi-root workspace. It follows the VS Code display language and shares the same content model and user configuration as the CLI.

The preview defaults to responsive desktop width and Day mode. Use the floating menu to select Night diagnostics, which darken the outer canvas and FaFa controls while keeping a light content surface. The article theme's text, background, code and image colors remain untouched, so a transparent light theme does not become unreadable on black. This is not an exact simulation of any particular WeChat client's color conversion. Width and display mode stay in the current preview panel and never enter source content, configuration or draft HTML; the current preview appearance is used only as a one-shot option when an export is explicitly started from the preview.

Use **FaFa: Export Current Source Document** from an article tree item, Explorer, a Markdown editor, the preview Webview context menu, or the preview floating menu. Ordinary entry points ask for HTML, PDF or PNG and then Day or Night; the preview floating menu reuses the current preview appearance. Confirm the destination in the save dialog. Default filenames preserve Unicode while replacing cross-platform forbidden characters and guarding Windows-reserved names, and Night adds `-night`. HTML works without a browser; PDF uses A4; PNG is a full-page long image at 390 CSS px and device pixel ratio 2 by default.

For PDF and PNG, configure an absolute Chrome, Edge, or Chromium executable in `fafa.browserPath`, use a compatible managed runtime, or use the system Chrome/Edge stable channel. The VSIX contains the `playwright-core` JavaScript package but no Chromium binary and never downloads one automatically. If no browser is available, explicitly run **FaFa: Install Export Browser** to install a matching headless shell under `<FAFA_HOME>/browsers/`, or open the browser-path setting. After either recovery action, run the export again; the extension does not also report the stale missing-browser error.

Export requires a trusted workspace. It writes only the destination selected in the save dialog, does not call WeChat or draft APIs, and never captures the preview Webview DOM.
