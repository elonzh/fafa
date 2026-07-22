# VS Code 扩展

FaFa 扩展以当前打开的文件夹或多根工作区为边界，发现每个工作区根目录的 `fafa.config.yaml`。它不维护“最近内容库”列表，也不递归寻找嵌套项目。

## 文章与诊断

Activity Bar 的 FaFa 视图展示项目、递归文章树、公众号账号和本地操作记录。文章可以通过树项或编辑器右键菜单打开、校验和预览；诊断写入 Problems 面板并定位源 Markdown。

## 预览

预览使用悬浮按钮菜单，不占用固定工具栏空间，支持：

- 切换 CSS 主题、Shiki 代码主题和图片图注；文章选择写入 front matter。
- 桌面宽度不限制，移动预览限制为 390px，不绘制假的设备外壳。
- 编辑器与预览双向同步滚动。
- 执行无副作用预检，或在明确确认后 `draft push` 到草稿箱。

预览专用宽度、交互脚本和源码定位标记不会进入 front matter、项目配置或最终微信公众号 HTML。

## 多平台 VSIX

Release 分别提供 `darwin-arm64`、`darwin-x64`、`win32-x64` 与 `linux-x64` VSIX，确保 Sharp 等原生依赖匹配 VS Code 所在平台。不要在另一平台重新命名或复用 VSIX。
