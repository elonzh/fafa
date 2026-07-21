# 桌面端

Electron 桌面端面向 macOS，把项目、文章树、编辑器、预览、主题和草稿操作放在一个窗口中。它复用 `@fafa/application`，不会独立实现 Markdown 或微信规则。

## 基本流程

1. 打开含 `fafa.config.yaml` 的目录。
2. 从递归文章树选择文章并编辑源 Markdown。
3. 查看诊断和微信样式预览。
4. 选择主题、Shiki 代码主题与 `imageCaption`，文章级选择写入 front matter。
5. 先执行草稿预检，再选择账号并明确确认写入。

项目文件变化会刷新文章树；存在 `.gitignore` 时监听与自动发现使用同一过滤规则。界面语言属于本机状态，不写入项目配置或文章。

## 打包边界

正式版本同时提供 DMG 与 ZIP，并包含可执行的内置 CLI、双语资源、预置 CSS、Shiki、MathJax、Mermaid 和 Sharp 原生模块。公开 macOS 发行物必须签名和公证；开发目录包只用于本地验证。
