# PDF 与图片导出设计

## 目标

在现有离线 HTML 构建基础上，为 CLI 与 VS Code 扩展增加 HTML、PDF 和 PNG 导出。三个格式
必须复用 `packages/application`、微信共享渲染器和现有素材管线；导出不得包含 VS Code
悬浮菜单、同步滚动脚本、设备外壳或 `data-fafa-line` 源码定位标记。

## 共享导出边界

新增 `packages/exporter`，只负责以下职责：

- 把共享渲染层产出的自包含文章 HTML 包装为本地导出文档。
- 使用 Playwright Core 驱动 Chromium，把文档转换为 PDF 或 PNG。
- 发现显式指定、FaFa 管理或系统安装的浏览器运行时。
- 在用户明确执行安装操作时，把匹配当前 Playwright Core 版本的 Chromium Headless Shell
  下载到 FaFa 用户目录。

导出包不得解析 Markdown、选择主题、生成 Mermaid 或 LaTeX、处理微信公众号素材，也不得
读取 VS Code Webview DOM。`FaFaService` 继续负责构建文章并把无源码定位标记的
`artifact.html` 交给导出包。HTML 导出直接返回 UTF-8 文档；PDF 与 PNG 才需要浏览器。

PDF 默认使用 A4、打印背景和屏幕媒体样式。PNG 默认以 390 CSS 像素宽度、2 倍设备像素比
输出完整长图；可在一次导出操作中覆盖宽度。纸张、图片宽度和输出格式是一次性操作参数，
不得写入 front matter 或项目配置。

## 浏览器运行时

VSIX、npm 包和 GitHub Release 不捆绑 Chromium 二进制，只携带 `playwright-core`。运行时
按以下顺序解析：

1. CLI 参数或 VS Code 用户设置显式指定的可执行文件。
2. FaFa 用户目录中已安装且与当前 Playwright Core、操作系统和 CPU 架构匹配的运行时。
3. Playwright 官方支持的系统 Chrome 与 Edge stable channel。

未找到浏览器时，HTML 导出仍可工作；PDF 与 PNG 返回稳定的 `BROWSER_NOT_FOUND` 错误和
可操作安装提示。不得在导出命令、扩展激活或依赖安装阶段静默下载浏览器。CLI 提供
`fafa browser status` 与 `fafa browser install`，VS Code 提供对应命令和缺失运行时操作。

受管理浏览器位于 `<FAFA_HOME>/browsers/`，不写入项目 `.fafa/`。安装器通过当前
`playwright-core` 的 CLI 子进程下载固定 revision，并写入带包版本、平台、架构和可执行
路径的 manifest。安装与定位子进程可以设置 `PLAYWRIGHT_BROWSERS_PATH`，不得修改共享
VS Code 扩展宿主进程的全局环境。

导出使用临时、空白浏览器上下文，不读取用户浏览器配置、Cookie 或扩展；默认保留 Chromium
沙箱。文档通过 `page.setContent()` 加载，所有图片必须已是 `data:` URL，并阻止 HTTP/HTTPS
请求。每次单篇导出结束关闭浏览器，批量能力不在本期范围。

## CLI 与 VS Code

CLI 新增：

```text
fafa export <article> --format html|pdf|png [--out <path>] [--width <pixels>] [--browser-path <path>]
fafa browser status [--browser-path <path>]
fafa browser install
```

`export` 默认格式为 `html`，默认写入 `.fafa/exports/<article-id>.<ext>`。`--width` 只影响
PNG。stdin 继续通过 `--source-path` 确定文章身份。JSON 协议使用稳定的 `export`、
`browser.status` 和 `browser.install` 命令名以及不翻译的格式 ID。

VS Code 在文章树、资源管理器、编辑器和 Webview 右键菜单以及预览悬浮菜单中提供导出入口。
用户选择格式后通过保存对话框确定路径。浏览器缺失时可以选择安装或配置
`fafa.browserPath`；下载操作必须由用户明确触发。导出仍要求受信任工作区，但不触发草稿预检
或微信公众号远端调用。

## 验证

单元测试通过注入浏览器页面和子进程适配器覆盖运行时优先级、manifest 失效、缺失错误、
安装写入、HTML 文档清洁度、PDF 参数和 PNG 参数，不下载或启动真实浏览器。应用测试验证
Mermaid、LaTeX 和普通素材仍来自现有构建管线，并且导出文档没有源码定位标记。

CLI 测试覆盖格式、默认路径、显式输出、宽度校验、稳定 JSON 和浏览器命令；VS Code 测试
覆盖双语消息、命令清单、菜单和 VSIX 中只包含 Playwright Core、不包含浏览器二进制。
交付前使用本机系统 Chrome 或 Edge 实际生成一份 PDF 与 PNG，检查文件签名和图片尺寸，
然后运行 `pnpm check`、`task vscode:verify` 与 `prek run --all-files`。
