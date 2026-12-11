# CLI 参考

## 全局选项与环境变量

所有命令均支持以下全局选项：

```text
--project <path>     指定含 fafa.config.yaml 的项目目录
--home <path>        覆盖用户级配置、账号凭据与浏览器目录（<FAFA_HOME>）
--language <locale>  固定 CLI 输出语言：zh-CN（默认）或 en
--json               输出稳定 JSON 协议（stdout 为结果，stderr 为诊断；--help/--version 仍输出可读文本）
```

环境变量与解析优先级：

- **用户目录（`<FAFA_HOME>`）**：`--home` → 环境变量 `FAFA_HOME` → 平台默认路径（macOS `~/Library/Application Support/fafa`，Linux/Windows `~/.config/fafa`）。
- **CLI 输出语言**：`--language` → `FAFA_LANGUAGE` → `LC_ALL` → `LC_MESSAGES` → `LANG`（跳过空值；非中文有效语言归入 `en`，默认 `zh-CN`）。Web 工作台界面语言独立保存在浏览器 `localStorage`，默认 `zh-CN`。
- **账号凭据变量**：`fafa account add --app-secret-env <ENV_NAME>` 中的环境变量名由用户自行指定（例如 `WECHAT_APP_SECRET`），FaFa 不会隐式读取固定变量名。

## 常用命令

| 命令                                                                                                                                                           | 作用                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `fafa ui [dir] [--article <path>] [--tab style\|deliver] [--print-url] [--port <port>] [--foreground] [--init] [--no-open]`                                    | 打开、启动工作台或输出直达链接（别名 `fafa serve`）          |
| `fafa service install [--port <port>] \| uninstall \| status \| start \| stop \| restart \| logs [--lines <1-2000>]`                                           | 管理用户级后台常驻服务（`logs` 默认输出 80 行）              |
| `fafa init [directory]`                                                                                                                                        | 在目标目录创建 `fafa.config.yaml`                            |
| `fafa articles`                                                                                                                                                | 递归列出已发现的源文稿                                       |
| `fafa check <article> [--source-path <path>]`                                                                                                                  | 校验并构建源文稿（不调用微信）                               |
| `fafa render <article> [--out <path>] [--source-path <path>]`                                                                                                  | 生成独立 HTML 预览（默认写入 `.fafa/previews/`）             |
| `fafa export <article> [--format html\|pdf\|png] [--appearance day\|night] [--out <path>] [--width <240-2000>] [--browser-path <path>] [--source-path <path>]` | 导出独立 HTML、PDF（A4）或 PNG 长图（不调用微信）            |
| `fafa browser status [--browser-path <path>]`                                                                                                                  | 检查可用的导出浏览器运行时                                   |
| `fafa browser install`                                                                                                                                         | 显式下载受管理的 Chromium 导出运行时                         |
| `fafa options`                                                                                                                                                 | 输出内置主题、8 套支持的代码主题、6 种图注模式与默认配置项键 |
| `fafa draft push <article> [--account <id>] [--dry-run] [--confirm-hash <hash>]`                                                                               | 预检或确认后创建/原位更新微信公众号草稿                      |
| `fafa operations [--limit <1-500>]`                                                                                                                            | 查看本地操作历史（默认 50 条）                               |
| `fafa account add --id <id> --name <name> --app-id <wx...> [--test] [--app-secret-env <ENV>] \| list \| remove <id> \| probe <id>`                             | 管理账号凭据与 Token/草稿读探测                              |

### 关键选项说明

- **标准输入（stdin）**：`check`、`render`、`export` 支持将 `<article>` 设为 `-` 并配合 `--source-path <existing-note.md>`，使相对素材、Obsidian 嵌入与文章身份可确定性解析；stdin 内容必须包含完整 front matter。
- **工作台直达参数**：
  - `--print-url`：自动复用或拉起后台服务，并在 stdout 仅打印单个裸 URL（适合脚本与 `orca tab create --url "$(fafa ui . --print-url)"`；不能与 `--foreground` 同时使用）。
  - `--json ui ... --print-url`：输出结构化 JSON，直达链接位于 `data.launchUrl`。
  - `--no-open`：仅禁止自动打开系统浏览器，服务未运行时仍可能在前台阻塞；后台静默获取链接请使用 `--print-url`。
- **草稿确认与默认账号**：
  - 首次添加的账号自动成为默认账号，执行 `draft push` 省略 `--account` 时使用默认账号。
  - `draft push --dry-run` 不调用微信公众号接口（仅若文章含 HTTPS 远程图会在构建时下载），输出预检动作、上传/复用数量与 `buildHash`。
  - 真实 `draft push` 在交互终端会等待明确确认；在非交互终端或自动化脚本中必须传入与预检一致的 `--confirm-hash <buildHash>`。若源文稿或依赖已变更，共享应用层拒绝写入并返回退出码 `3`。
- **账号探测边界**：`fafa account probe <id>` 验证 `access_token` 获取与草稿列表读接口（可能刷新本地 Token 缓存），不写入草稿也不等同于验证草稿写入或素材上传权限。

## 退出码

| 退出码 | 含义                                                                                |
| ------ | ----------------------------------------------------------------------------------- |
| `0`    | 成功                                                                                |
| `2`    | 命令用法、项目、配置错误，或 PDF/PNG 缺少浏览器（`BROWSER_NOT_FOUND`）              |
| `3`    | 内容校验、素材、确认缺失或构建哈希过期错误                                          |
| `4`    | 账号或凭据缺失                                                                      |
| `5`    | 微信接口或草稿交付失败                                                              |
| `1`    | 未分类内部错误，或导出/浏览器安装失败（`EXPORT_FAILED` / `BROWSER_INSTALL_FAILED`） |

## 导出

导出前先校验源文稿，再选择一次性的输出格式与显示模式：

```sh
fafa --project . check content/hello.md
fafa --project . export content/hello.md --format html
fafa --project . export content/hello.md --format pdf --out article.pdf
fafa --project . export content/hello.md --format png --width 430
fafa --project . export content/hello.md --format png --appearance night
cat draft.md | fafa --project . export - --source-path content/hello.md --format html
```

`--format` 默认为 `html`；`--appearance` 接受 `day` 或 `night`，默认 `day`。夜间模式使用深色外层画布和浅色内容面，保留文章主题、代码、普通图片、Mermaid 与 LaTeX 的原始颜色。显示模式不会写入 front matter、项目配置或微信公众号 HTML。

未指定 `--out` 时，文件写入 `.fafa/exports/<文章 ID>.<格式>`；夜间导出写入 `.fafa/exports/<文章 ID>-night.<格式>`。PNG 默认宽度为 390 CSS 像素、设备像素比为 2；`--width` 接受 240–2000 且只影响 PNG。HTML 不需要浏览器；PDF 使用 A4，PNG 输出完整长图。所有格式都复用共享应用层构建结果，不调用微信公众号，也不修改 Markdown、front matter 或项目配置。默认文件名保留规范化后的 Unicode 文章 ID，按 UTF-8 字节长度安全截断并统一替换跨平台非法字符、规避 Windows 保留名。

PDF 和 PNG 按以下优先级寻找运行时：

1. `--browser-path <path>` 显式指定的 Chrome 或 Edge 可执行文件；
2. FaFa 用户目录（`<FAFA_HOME>/browsers/`）中与当前 Playwright Core 版本、平台和架构匹配的受管理运行时（若受管理运行时启动失败会自动回退到系统浏览器）；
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

运行时安装到 `<FAFA_HOME>/browsers/`，不会写入项目 `.fafa/`。未找到浏览器时，HTML 导出仍可使用；PDF 和 PNG 返回稳定的 `BROWSER_NOT_FOUND` 错误（退出码 `2`）。
