# VS Code 扩展

FaFa 扩展以当前打开的文件夹或多根工作区为边界，发现每个工作区根目录的 `fafa.config.yaml`。它不维护“最近内容库”列表，也不递归寻找嵌套项目。

## 文章与诊断

Activity Bar 的 FaFa 视图展示项目、递归文章树、公众号账号和本地操作记录。文章可以通过树项或编辑器右键菜单打开、校验和预览；诊断写入 Problems 面板并定位源 Markdown。

## 预览

预览使用悬浮按钮菜单，不占用固定工具栏空间，支持：

- 切换 CSS 主题、Shiki 代码主题和图片图注；文章选择写入 front matter。
- 桌面宽度不限制，移动预览限制为 390px，不绘制假的设备外壳。
- 在日间和夜间阅读环境间切换，用于检查主题在深色背景中的可读性。
- 编辑器与预览双向同步滚动。
- 执行无副作用预检，或在明确确认后 `draft push` 到草稿箱。

日间是默认显示模式。夜间诊断只把预览画布、文章容器和 FaFa 控件切换为深色，保留主题生成的文字、背景、代码和图片颜色，因此可以暴露主题本身的低对比度或过亮背景。它不精确模拟特定微信客户端的颜色转换算法。显示模式与宽度选择都只按当前预览面板保留，不会进入 front matter、项目配置、导出或最终微信公众号 HTML。

## 导出

文章树、资源管理器、Markdown 编辑器和预览 Webview 的右键菜单，以及预览悬浮菜单，都调用同一个 `fafa.exportArticle` 命令。选择格式后，VS Code 显示保存对话框；默认文件名使用文章 ID，默认位置是源文稿所在目录。默认文件名保留 Unicode，并统一替换跨平台非法字符、规避 Windows 保留名。确认目标后，扩展才通过共享应用层构建文章，并使用 VS Code 文件系统 API 写入所选位置。

支持三种格式：

- HTML：自包含文档，不需要浏览器。
- PDF：A4 纸张，保留背景。
- PNG：完整长图，默认宽 390 CSS px、设备像素比为 2，即默认输出宽 780 像素。

PDF 和 PNG 依次使用：

1. `fafa.browserPath` 用户设置指定的 Chrome、Edge 或 Chromium 可执行文件绝对路径；
2. 与当前 Playwright Core 版本和平台匹配的 FaFa 受管理运行时；
3. 系统 Chrome 或 Edge stable channel。

VSIX 只包含 `playwright-core` JavaScript 包，不捆绑 Chromium，也不会在扩展激活或普通导出时下载浏览器。未找到浏览器时，扩展只提供“安装 FaFa 浏览器”或打开 `fafa.browserPath` 设置。只有用户明确选择安装后，匹配版本的 Chromium Headless Shell 才会写入 `<FAFA_HOME>/browsers/`，不会写入项目 `.fafa/`。安装完成或打开设置后，扩展会明确提示重新执行导出，不会同时报告旧的浏览器缺失错误。

导出要求受信任工作区，但不会调用微信公众号、草稿预检、素材上传或草稿接口。导出文档来自共享应用层的清洁构建结果，不会截取 Webview DOM，也不包含悬浮菜单、同步脚本、设备外壳或源码定位标记。

## 多平台 VSIX

Release 分别提供 `darwin-arm64`、`darwin-x64`、`win32-x64` 与 `linux-x64` VSIX，确保 Sharp 等原生依赖匹配 VS Code 所在平台。不要在另一平台重新命名或复用 VSIX。
