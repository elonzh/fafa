# CLI 参考

全局选项：

```text
--project <path>     指定含 fafa.config.yaml 的项目
--home <path>        覆盖用户级配置与凭据目录
--language <locale>  en 或 zh-CN
--json               输出稳定 JSON 协议（诊断写 stderr）
```

常用命令：

| 命令                                                                                                                              | 作用                                    |
| --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `fafa ui [directory] [--article <path>] [--tab style\|deliver] [--print-url] [--port <port>] [--foreground] [--init] [--no-open]` | 打开、启动或输出本地 Web 工作台直达链接 |
| `fafa service install\|uninstall\|status\|start\|stop\|restart\|logs`                                                             | 管理开机自启后台常驻服务                |
| `fafa init [directory]`                                                                                                           | 初始化项目                              |
| `fafa articles`                                                                                                                   | 列出递归发现的文章                      |
| `fafa check <article>`                                                                                                            | 离线校验                                |
| `fafa render <article> [--out <path>]`                                                                                            | 生成离线预览                            |
| `fafa export <article> [options]`                                                                                                 | 导出 HTML、PDF 或 PNG                   |
| `fafa browser status [--browser-path <path>]`                                                                                     | 检查导出浏览器                          |
| `fafa browser install`                                                                                                            | 显式安装受管理的导出浏览器              |
| `fafa theme list\|set`                                                                                                            | 查看或设置 CSS 主题                     |
| `fafa code-theme list\|set`                                                                                                       | 查看或设置 Shiki 主题                   |
| `fafa image-caption list\|set`                                                                                                    | 查看或设置 `imageCaption`               |
| `fafa draft push <article> --account <id> [--dry-run]`                                                                            | 预检或投递草稿                          |
| `fafa operations [--limit <number>]`                                                                                              | 查看本地操作记录                        |
| `fafa account add\|list\|remove\|probe`                                                                                           | 管理账号并无副作用探测接口              |

从标准输入校验、渲染或导出时必须将文章参数设为 `-` 并提供 `--source-path`，让 Obsidian 嵌入和相对素材具有明确的现有笔记身份。`draft push --dry-run` 不调用远端写接口；真实投递需要明确确认并只写入草稿箱。

## 退出码

| 退出码 | 含义                         |
| ------ | ---------------------------- |
| `0`    | 成功                         |
| `2`    | 命令用法、项目或配置错误     |
| `3`    | 内容校验、素材或过期构建错误 |
| `4`    | 账号或凭据缺失               |
| `5`    | 微信接口或草稿交付失败       |
| `1`    | 未分类的内部错误             |

## 导出

导出前先离线校验源文稿，再选择一次性的输出格式与显示模式：

```sh
fafa --project . check content/hello.md
fafa --project . export content/hello.md --format html
fafa --project . export content/hello.md --format pdf --out article.pdf
fafa --project . export content/hello.md --format png --width 430
fafa --project . export content/hello.md --format png --appearance night
cat draft.md | fafa --project . export - --source-path content/hello.md --format html
```

`--format` 默认为 `html`；`--appearance` 接受 `day` 或 `night`，默认 `day`。夜间模式使用深色外层画布和浅色内容面，保留文章主题、代码、普通图片、Mermaid 与 LaTeX 的原始颜色。显示模式不会写入 front matter、项目配置或微信公众号 HTML。

未指定 `--out` 时，文件写入 `.fafa/exports/<文章 ID>.<格式>`；夜间导出写入 `.fafa/exports/<文章 ID>-night.<格式>`。PNG 默认宽度为 390 CSS 像素、设备像素比为 2；`--width` 接受 240–2000 且只影响 PNG。HTML 不需要浏览器；PDF 使用 A4，PNG 输出完整长图。所有格式都复用共享应用层构建结果，不调用微信公众号，也不修改 Markdown、front matter 或项目配置。默认文件名保留 Unicode 文章 ID，并统一替换跨平台非法字符、规避 Windows 保留名；不同中文文章 ID 不会被压缩成同一个 ASCII 占位名。

PDF 和 PNG 按以下优先级寻找运行时：

1. `--browser-path <path>` 显式指定的 Chrome 或 Edge 可执行文件；
2. FaFa 用户目录中与当前 Playwright Core 版本、平台和架构匹配的受管理运行时；
3. Playwright 官方支持的系统 `chrome`、`msedge` stable channel。

FaFa 只依赖 Playwright Core，不捆绑 Chromium，也不会自动下载浏览器。可以先检查：

```sh
fafa browser status
fafa browser status --browser-path /path/to/chrome
```

仅当你明确希望下载受管理运行时时执行：

```sh
fafa browser install
```

运行时安装到 FaFa 用户目录的 `browsers/`，不会写入项目 `.fafa/`。未找到浏览器时，HTML 导出仍可使用；PDF 和 PNG 返回稳定的 `BROWSER_NOT_FOUND` 错误。
