# 导出日间与夜间显示模式设计

## 背景

当前日间/夜间状态只保存在 VS Code Webview 的 `getState`/`setState` 中。共享导出契约只接收
`format`、`width` 和 `browserPath`，预览点击“导出”时也只向扩展宿主发送
`{ type: "exportArticle" }`，因此 HTML、PDF 和 PNG 永远由白色导出文档生成。这个限制来自
入口与共享导出层之间缺少显示模式参数，不是 Chromium 或文件格式能力限制。

## 目标

- HTML、PDF 和 PNG 支持一次性的 `day` 与 `night` 导出模式。
- CLI 使用稳定参数 `--appearance day|night`，缺失时默认 `day`。
- VS Code 从预览悬浮菜单导出时沿用当前预览模式；从文章树、编辑器或右键菜单导出时显式选择
  日间或夜间。
- 夜间导出与夜间预览使用相同产品语义：深色外层阅读环境、浅色内容面，保留主题生成的文字、
  背景、代码、图片、Mermaid 和 LaTeX 颜色。
- 显示模式不得写入 Markdown、front matter、项目配置、`.fafa/state.json` 或公众号草稿 HTML。

## 方案选择

采用“共享导出层的一次性显示模式”：

1. `@fafa/exporter` 定义 `ExportAppearance = "day" | "night"`，负责生成没有脚本和预览控件的
   静态文档。
2. `@fafa/application` 只转发本次导出选项，继续复用同一次文章构建结果。
3. CLI 和 VS Code 只负责收集选择，不自行拼接夜间 CSS。
4. 导出结果与 JSON 日志记录稳定的 `appearance`，夜间默认文件名增加 `-night`，避免覆盖同篇
   文章的日间文件。

没有采用以下方案：

- 截取 Webview DOM：会把悬浮菜单、同步脚本、设备宽度和源码定位状态带入正式导出，并绕过
  共享应用层。
- 把显示模式写入文章或项目默认值：导出外观是一次性输出选项，不应改变内容权威来源。
- 自动改写主题为暗色或对整页反色：会破坏品牌色、Shiki、图片、Mermaid 和 LaTeX。

## 静态文档语义

`createExportDocument` 根据 `appearance` 生成以下环境：

- `day`：白色页面和白色内容面，不增加外层留白，保持现有输出。
- `night`：`html/body` 使用 `#111827`，正文内容面保持 `#fff`；只在垂直方向保留克制的深色
  画布边缘，不缩减 PNG 指定的正文宽度。
- 两种模式都移除 `data-fafa-line`，不包含 `<script>`、Webview 控件或运行时主题转换。

PDF 和 PNG 继续使用 `playwright-core`、显式 `chromiumSandbox: true`、现有浏览器解析顺序和网络
拦截。HTML 仍不需要浏览器。

## 入口交互

### CLI

```sh
fafa export article.md --format html --appearance night
fafa export article.md --format pdf --appearance night --out article-night.pdf
fafa export article.md --format png --appearance night --width 390
```

非法值返回 `CONFIG_INVALID` 和用法退出码 `2`。JSON 成功结果包含
`appearance: "day" | "night"`。

### VS Code

- 格式选择后增加本地化的显示模式选择。
- 预览中的导出消息携带当前 `selectedAppearance`，扩展直接使用该建议值，不再重复询问。
- 文章树、资源管理器、编辑器与右键菜单没有面板状态，继续选择日间或夜间。
- 保存对话框默认文件名由共享 `exportFilename` 生成；夜间使用
  `<article-id>-night.<format>`。

取消格式、显示模式或保存位置都返回现有的显式取消状态；浏览器缺失恢复流程保持不变。

## 测试与验证

- exporter 单元测试覆盖默认日间、显式夜间、清洁 HTML 和日夜文件名。
- application 测试覆盖 `appearance` 向共享导出层传播。
- CLI 测试覆盖默认值、显式夜间、非法值、JSON 结果与默认文件名。
- VS Code 测试覆盖选择顺序、预览消息携带当前模式、右键入口选择和本地化文案。
- 实际使用系统 Chrome 导出同一标准文章的日间/夜间 HTML、PDF 和 PNG，检查夜间画布、浅色内容
  面、图片与静态图表未反色，且不存在 Webview 控件或脚本。
- 交付前运行 `pnpm check`、`task vscode:verify`、`prek run --all-files` 和 `git diff --check`。
