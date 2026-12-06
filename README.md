# 发发 FaFa

[![CI](https://github.com/elonzh/fafa/actions/workflows/ci.yml/badge.svg)](https://github.com/elonzh/fafa/actions/workflows/ci.yml)
[![Documentation](https://github.com/elonzh/fafa/actions/workflows/docs.yml/badge.svg)](https://elonzh.github.io/fafa/)
[![Release](https://github.com/elonzh/fafa/actions/workflows/release.yml/badge.svg)](https://github.com/elonzh/fafa/releases)
[![npm](https://img.shields.io/npm/v/@elonzh/fafa)](https://www.npmjs.com/package/@elonzh/fafa)

发发（FaFa）是一个本地优先的微信公众号 Markdown 排版、预览、导出与草稿投递工具箱：以本地 Markdown、front matter 和图片为权威来源，生成稳定的微信公众号内联 HTML，并安全地创建或原位更新公众号草稿。

单一 npm 包 `@elonzh/fafa` 同时提供 **命令行（CLI）** 与 **本机常驻多内容库 Web 工作台**，并配套用于日常写作与主题验收的 **Agent Skills**。

> 发发的远端终点永远是微信公众号草稿箱。项目没有 `publish` 命令，也不调用微信正式发布接口；最终发布必须在公众号后台人工完成。

完整使用指南与参考手册见公开文档站 **[https://elonzh.github.io/fafa/](https://elonzh.github.io/fafa/)**。

## 核心能力

- **本地内容库与 Obsidian 兼容**：直接管理一个或多个 Markdown 内容目录并遵循 `.gitignore`；支持 Obsidian 笔记、标题、块与图片嵌入。
- **微信公众号稳定排版**：内置 7 套 CSS 主题（`default`、`minimal`、`warm`、`tech`、`elegant`、`green`、`official`）并支持项目自定义 CSS；支持 Shiki 代码高亮、Mermaid 图表、LaTeX 公式与 6 种图片图注策略。
- **本机常驻多内容库 Web 工作台**：开机自启后常驻本机（默认 `http://127.0.0.1:47890`），浏览器、PWA 独立窗口或 Orca 内嵌标签页免解锁直连；在外部编辑器（Orca、VS Code、Obsidian、Cursor、AI Agent）保存后自动热刷新预览并保持滚动位置，支持 760px / 390px 切换、日间/夜间外层画布与一键「复制正文」。
- **离线多格式导出**：支持 HTML、PDF（A4）与 PNG 长图导出，支持 `day` / `night` 外观模式且不污染正文与配置。
- **安全草稿投递与中英文双语**：正文图片不污染永久素材库，仅封面上传为永久素材；投递前先无副作用预检、确认后原位更新同一草稿；CLI 与 Web 工作台均支持简体中文（默认）与英文。

## 快速安装

需要 macOS、Windows 或 Linux 以及 Node.js 22.12+。离线校验、预览与导出无需微信账号或网络。

### 1. 安装 CLI 与内置 Web 工作台（npm）

```sh
npm install -g @elonzh/fafa
fafa --version
```

无需全局安装时，也可单次执行 `npx @elonzh/fafa --version`。

### 2. 启动本机常驻 Web 工作台

```sh
# 一次安装开机自启后台服务（默认 http://127.0.0.1:47890）
fafa service install

# 打开本地 Web 工作台（可指定内容库目录或 --article 直达具体文章）
fafa ui
fafa ui ./my-content --article content/hello.md

# 一行获取可用直达 URL（自动确保后台工作台已就绪，适合脚本或 Orca 等内嵌浏览器）
orca tab create --url "$(fafa ui ./my-content --article content/hello.md --print-url)" --focus
```

详细用法见[本地常驻 Web 工作台指南](https://elonzh.github.io/fafa/guide/web-workbench)。

### 3. 安装 Agent Skills（可选）

仓库在 `skills/` 提供 `fafa`（写作、校验、预览、导出与草稿工作流）与 `creating-fafa-themes`（主题设计与四象限视觉验收）两个 Agent Skill，可通过 `skills` CLI 安装：

```sh
# 一次安装全部两个 Skill（全局）
npx skills add elonzh/fafa --global

# 或按需安装单个 Skill
npx skills add elonzh/fafa --skill fafa --global
npx skills add elonzh/fafa --skill creating-fafa-themes --global
```

可用 `--list` 查看可用 Skill，或用 `-a <agent>` 指定目标 Agent（如 `codex`、`claude-code`）；不使用 `npx skills` 时，可将 `skills/fafa` 与 `skills/creating-fafa-themes` 复制到 `~/.agents/skills/`。

## 5 分钟上手

```sh
fafa init ./my-content
cd my-content

fafa --project . articles
fafa --project . check content/hello.md
fafa --project . render content/hello.md
fafa --project . export content/hello.md --format png --width 390
```

配置公众号账号并投递草稿（AppSecret 从环境变量读取一次后以 `0600` 权限保存在用户配置目录，不进入项目 Git）：

```sh
export WECHAT_SECRET='replace-me'
fafa account add --id main --name 主账号 --app-id wx123 --app-secret-env WECHAT_SECRET
unset WECHAT_SECRET

fafa account probe main
fafa --project . draft push content/hello.md --account main --dry-run
fafa --project . draft push content/hello.md --account main
```

## 内容结构与配置

```text
my-content/
├── fafa.config.yaml          # 项目配置（省略 contentDirs 时默认当前目录）
├── themes/brand.css          # 可选项目自定义 CSS 主题
├── shared/                   # 可选共享素材或 Obsidian 共享片段
└── content/
    ├── my-article.md         # 带 title front matter 的源文稿
    └── my-article/cover.png
```

```yaml
# fafa.config.yaml
version: 1
contentDirs:
  - content
defaults:
  theme: default
  codeTheme: github-light
  imageCaption: none
  author: 作者名
```

更多配置与写作细节见公开文档：[项目配置](https://elonzh.github.io/fafa/reference/configuration)、[Front matter](https://elonzh.github.io/fafa/reference/frontmatter)、[主题与图注](https://elonzh.github.io/fafa/reference/themes)、[Markdown 与富内容](https://elonzh.github.io/fafa/guide/markdown)、[Obsidian 工作流](https://elonzh.github.io/fafa/guide/obsidian)。

## CLI 概览

所有命令均支持全局参数 `--project <path>`、`--home <path>`、`--language <zh-CN|en>` 与 `--json`。

| 命令                                                                                                                           | 作用                           | 远端/副作用           |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ | --------------------- |
| `fafa ui [directory] [--article <path>] [--tab style\|deliver] [--print-url] [--port <n>] [--foreground] [--init] [--no-open]` | 启动或输出工作台直达链接       | 本机回环服务          |
| `fafa service install\|uninstall\|status\|start\|stop\|restart\|logs`                                                          | 管理开机自启后台常驻服务       | 用户级后台服务        |
| `fafa init [directory]`                                                                                                        | 初始化项目配置                 | 只写本地文件          |
| `fafa articles`                                                                                                                | 递归列出源文稿                 | 完全离线              |
| `fafa check <article>`                                                                                                         | 离线校验并构建                 | 完全离线              |
| `fafa render <article> [--out <path>]`                                                                                         | 输出离线 HTML 预览             | 完全离线              |
| `fafa export <article> [--format html\|pdf\|png] [--appearance day\|night]`                                                    | 导出独立 HTML、PDF 或 PNG      | 完全离线              |
| `fafa browser status\|install`                                                                                                 | 检查或显式安装受控导出浏览器   | `install` 下载运行时  |
| `fafa theme list\|set`                                                                                                         | 查看或设置 CSS 主题            | 写项目配置            |
| `fafa code-theme list\|set`                                                                                                    | 查看或设置 Shiki 代码主题      | 写项目配置            |
| `fafa image-caption list\|set`                                                                                                 | 查看或设置图片图注策略         | 写项目配置            |
| `fafa draft push <article> --account <id> [--dry-run]`                                                                         | 预检或创建/原位更新草稿        | 非 dry-run 写微信草稿 |
| `fafa operations [--limit <n>]`                                                                                                | 查看本地操作记录               | 离线只读              |
| `fafa account add\|list\|remove\|probe`                                                                                        | 管理账号凭据与无副作用权限探测 | `probe` 调用微信      |

完整参数与退出码说明见 [CLI 参考](https://elonzh.github.io/fafa/reference/cli)。

## 源码开发与架构

参与开发需要 Node.js 22+、pnpm 11 与 [Task](https://taskfile.dev/)：

```sh
pnpm install
pnpm check          # 全库检查与测试
task dev:install    # 构建并符号链接本地开发版 CLI 与 Skills
```

系统架构、模块职责、渲染/投递管线与发布机制见唯一架构文档 **[docs/architecture.md](./docs/architecture.md)**，完整工程与提交约定见 **[AGENTS.md](./AGENTS.md)**。
