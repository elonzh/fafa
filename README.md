# 发发 FaFa

[![CI](https://github.com/elonzh/fafa/actions/workflows/ci.yml/badge.svg)](https://github.com/elonzh/fafa/actions/workflows/ci.yml)
[![Documentation](https://github.com/elonzh/fafa/actions/workflows/docs.yml/badge.svg)](https://elonzh.github.io/fafa/)
[![Release](https://github.com/elonzh/fafa/actions/workflows/release.yml/badge.svg)](https://github.com/elonzh/fafa/releases)
[![npm](https://img.shields.io/npm/v/@elonzh/fafa)](https://www.npmjs.com/package/@elonzh/fafa)

发发（FaFa）是一个本地优先的微信公众号 Markdown 排版、预览、导出与草稿投递工具箱：以本地 Markdown、front matter 和图片为唯一权威来源，离线生成稳定的微信公众号内联 HTML，并安全地创建或原位更新微信公众号草稿。

单一 npm 包 `@elonzh/fafa` 同时提供 **命令行（CLI）** 与 **本机常驻多内容库 Web 工作台**，并配套用于日常写作与主题验收的 **Agent Skills**。所有入口复用同一套 TypeScript 渲染、校验、导出与投递核心。

> 发发的远端终点永远是微信公众号草稿箱。项目没有 `publish` 命令，也不调用微信正式发布接口；最终发布必须在公众号后台人工完成。

完整使用指南与参考手册见公开文档站 **[https://elonzh.github.io/fafa/](https://elonzh.github.io/fafa/)**（中文源位于 [`apps/docs/docs`](./apps/docs/docs)，英文文档位于 [`apps/docs/i18n/en`](./apps/docs/i18n/en)）。

```mermaid
flowchart LR
  SOURCE["Markdown front matter、正文与素材"] --> CHECK["离线校验"]
  CHECK --> RENDER["微信 HTML / 实时预览 / HTML·PDF·PNG 导出"]
  RENDER --> PLAN["草稿投递预检"]
  PLAN -->|"用户明确确认"| PUSH["创建或原位更新草稿"]
  PUSH --> REVIEW["公众号后台人工审核与发布"]
```

## 核心能力

- **本地内容库与 Obsidian 兼容**：递归发现一个或多个 `contentDirs` 下声明了 `title` front matter 的 Markdown，遵循项目根 `.gitignore`；支持 Obsidian 整篇、标题、块与图片嵌入，普通内部链接安全降级为可读文字。
- **稳定微信公众号 HTML 渲染**：拒绝原始 HTML、越界素材与不安全链接；提供 7 套内置 CSS 主题（`default`、`minimal`、`warm`、`tech`、`elegant`、`green`、`official`）与项目自定义 CSS，构建期完成级联解析、变量实体化与全内联。
- **富内容离线构建**：Shiki（Oniguruma/WASM）代码高亮、Mermaid 流程图/时序图/类图/状态图/ER 图/XY 图转静态 PNG、MathJax 受限组件行内/块级 LaTeX 转静态 PNG，以及 6 种图片图注策略（`title-first`、`alt-first`、`title-only`、`alt-only`、`filename`、`none`）。
- **本机常驻多内容库 Web 工作台**：`fafa service install` 一键安装开机自启后台服务（默认监听 `http://127.0.0.1:47890`），本机浏览器与 PWA 窗口免解锁直连；基于 `fs.watch` + SSE 监听外部编辑器（Orca、VS Code、Obsidian、Cursor、AI Agent）保存并热刷新预览且保持滚动位置。
- **多格式离线导出**：支持 HTML、PDF（A4）与 PNG 长图导出，支持 `day` / `night` 一次性外层诊断画布（正文保持浅色且不反色媒体）；PDF/PNG 仅按需复用显式浏览器、受控 Chromium 或系统 Chrome/Edge，绝不静默下载。
- **安全草稿投递与中英文双语**：正文图片走图文图片接口不污染永久素材库，仅封面上传为永久素材；构建哈希防止内容变更后误投；CLI 与 Web 工作台默认简体中文并完整支持英文。

## 环境要求

- macOS、Windows 或 Linux
- Node.js 22.12 或更高版本（源码开发还需 pnpm 11 与 [Task](https://taskfile.dev/)）
- 具备草稿与素材接口权限的微信公众号账号（仅远端草稿能力需要；离线校验、预览与导出无需微信账号或网络）

## 快速安装

### 1. 安装 CLI 与内置 Web 工作台（npm）

```sh
npm install -g @elonzh/fafa
fafa --version
```

无需全局安装时，也可单次执行：

```sh
npx @elonzh/fafa --version
```

### 2. 启动本机常驻 Web 工作台

```sh
# 一次安装开机自启后台服务（默认 http://127.0.0.1:47890）
fafa service install

# 打开本地 Web 工作台（可传项目目录或 --article 直达具体文章；加 --print-url 仅输出链接）
fafa ui
fafa ui ./my-content --article content/hello.md
fafa ui ./my-content --article content/hello.md --print-url
```

- **三栏工作台**：左侧可拖拽调宽的内容库切换与文章目录树（底部集成账号与操作记录入口）；居中校样台支持 `桌面 760px` / `手机 390px`、`日间` / `夜间` 外层诊断画布、实时同步状态与一键「复制正文」；右侧检查器按「排版 / 投递」分栏管理单篇样式覆盖、内容库默认配置、离线校验、两步草稿箱投递与 HTML/PDF/PNG 导出。
- **多内容库隔离**：内容库登记表仅保存在用户目录 `<FAFA_HOME>/libraries.json`，不污染任何项目仓库；每个内容库拥有独立运行时、缓存与文件监听器。
- **安全与体验**：严格仅绑定 `127.0.0.1`、禁止跨站 CORS、校验 `Host` / `Origin` / `Sec-Fetch-Site` 及写请求防 CSRF 头，本机任意浏览器、PWA 独立窗口或 Orca 内嵌浏览器均可免解锁直连。详见[本地常驻 Web 工作台指南](https://elonzh.github.io/fafa/guide/web-workbench)。

### 3. 安装 Agent Skills（可选）

仓库在 `skills/` 目录提供两个 Agent Skill：`fafa`（写作、校验、预览、导出与草稿工作流）与 `creating-fafa-themes`（主题设计与日间/夜间、390px/760px 四象限视觉验收）。先完成上方 CLI 安装，再通过开放 `skills` CLI 安装：

```sh
# 一次安装全部两个 Skill（全局）
npx skills add elonzh/fafa --global

# 或按需安装单个 Skill
npx skills add elonzh/fafa --skill fafa --global
npx skills add elonzh/fafa --skill creating-fafa-themes --global
```

可用 `--list` 查看仓库 Skill，或用 `-a <agent>` 指定目标 Agent（如 `codex`、`claude-code`）；不使用 `npx skills` 时，可将 `skills/fafa` 与 `skills/creating-fafa-themes` 复制到 `~/.agents/skills/`。

## 5 分钟上手

初始化内容库并完成离线校验、预览与导出：

```sh
fafa init ./my-content
cd my-content

fafa --project . articles
fafa --project . check content/hello.md
fafa --project . render content/hello.md
fafa --project . export content/hello.md --format png --width 390
```

配置公众号账号（从环境变量读取一次后以 `0600` 权限写入 `<FAFA_HOME>/config.json`，不留 shell 历史且不进入 Git）：

```sh
export WECHAT_SECRET='replace-me'
fafa account add --id main --name 主账号 --app-id wx123 --app-secret-env WECHAT_SECRET
unset WECHAT_SECRET

# 只读探测权限 -> 无副作用预检 -> 确认后写入草稿箱
fafa account probe main
fafa --project . draft push content/hello.md --account main --dry-run
fafa --project . draft push content/hello.md --account main
```

克隆源码仓库后，也可以直接体验内置示例（普通内容库与 Obsidian vault）：

```sh
pnpm install
pnpm fafa --project examples/getting-started check content/markdown-syntax.md
pnpm fafa --project examples/obsidian-vault render "文章/Obsidian 示例.md"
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

文章标题、作者、摘要、封面、原文链接、评论设置以及单篇覆盖（`theme`、`codeTheme`、`imageCaption`）保存在 Markdown front matter 中，且必须与公众号账号无关（禁止写入 `account`、`accountId` 或 `accounts`）。预览、草稿回执与素材缓存写入 Git 忽略的 `.fafa/` 目录。

更多细节见公开文档：[项目配置](https://elonzh.github.io/fafa/reference/configuration)、[Front matter](https://elonzh.github.io/fafa/reference/frontmatter)、[主题与图注](https://elonzh.github.io/fafa/reference/themes)、[Markdown 与富内容](https://elonzh.github.io/fafa/guide/markdown)与[Obsidian 工作流](https://elonzh.github.io/fafa/guide/obsidian)。

## CLI 概览

所有命令均支持全局参数 `--project <path>`、`--home <path>`、`--language <zh-CN|en>` 与 `--json`（stdout 输出稳定 JSON 协议，诊断写 stderr）。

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

从 stdin 校验、渲染或导出时，使用 `-` 作为文章路径并配合 `--source-path` 指定内容库中已有源文稿。稳定退出码：`0` 成功、`2` 用法/配置错误、`3` 内容校验/素材/构建过期、`4` 账号/凭据缺失、`5` 微信接口或投递失败、`1` 未分类内部错误。完整命令参数见 [CLI 参考](https://elonzh.github.io/fafa/reference/cli)。

## 架构

```mermaid
flowchart LR
  TERMINAL["终端 CLI"] --> CLI["apps/cli"]
  SKILL["Agent Skills"] --> CLI
  BROWSER["浏览器 / PWA / Orca"] --> WEB["apps/web"]
  WEB --> SERVER["packages/web-server"]
  CLI --> SERVER
  CLI --> APP["packages/application"]
  SERVER --> APP
  APP --> CONFIG["packages/config"]
  APP --> MARKDOWN["packages/markdown"]
  MARKDOWN --> ASSETS["packages/assets"]
  ASSETS --> RENDERER["packages/renderer-wechat"]
  APP --> EXPORTER["packages/exporter"]
  APP --> ADAPTER["packages/wechat-adapter"]
  ADAPTER --> CLIENT["packages/wechat-client"]
  CLIENT --> DRAFT["微信公众号草稿箱"]
```

- `packages/domain`：平台中立类型、诊断与稳定错误码。
- `packages/i18n`：语言规范化、插值与共享本地化工具。
- `packages/config`：项目配置、多内容库注册表、文章 front matter 编辑、账号凭据与安全路径。
- `packages/markdown`：Markdown/GFM AST、Obsidian 嵌入展开、素材发现与安全校验。
- `packages/assets`：远程下载保护、图片转码压缩与内容哈希缓存。
- `packages/renderer-wechat`：7 套内置 CSS 主题、级联内联、Shiki、Mermaid、MathJax、图注与构建哈希。
- `packages/exporter`：HTML、PDF 与 PNG 共享导出与可选 Chromium 运行时管理。
- `packages/wechat-client`：项目无关的公众号 Token、素材与草稿箱 API 客户端。
- `packages/wechat-adapter`：文件 Token 缓存与 FaFa 错误映射（无正式发布接口）。
- `packages/application`：离线构建、幂等草稿投递、JSON 状态映射与操作记录。
- `packages/web-server`：本机回环 HTTP/SSE 服务端、多内容库运行时池、文件监听与跨平台后台服务管理。
- `apps/web`：本地多内容库 Web 工作台前端（React 19 + Tailwind CSS v4 + TanStack Router/Query + PWA）。
- `apps/cli`：命令行入口与 `@elonzh/fafa` 单包发行构建（内嵌内置主题与 Web 工作台静态产物）。
- `apps/docs`：中英文 Docusaurus 公开文档站。

## 源码开发与发版

### 开发版安装与日常检查

```sh
pnpm install
pnpm check                  # catalog、自动化、发版契约、格式、lint、typecheck、build、测试
task dev:install            # 构建 CLI + Web 并符号链接到 ~/.local/bin/fafa 与 ~/.agents/skills/
task cli:verify             # 打包并离线验证 @elonzh/fafa npm 压缩包
task docs:verify            # 构建并验证中英文 Docusaurus 文档站
```

- 仓库使用 Oxc（Oxfmt + Oxlint）统一格式化与静态检查，使用 [prek](https://prek.j178.dev/) 管理 `pre-commit` 与 `commit-msg` 钩子（`pnpm prek:install` / `pnpm prek:run`）。
- 所有第三方依赖统一在 `pnpm-workspace.yaml` catalog 中声明（`catalogMode: strict`）；内部包使用 `workspace:*`。
- 真实微信公众号集成测试默认不进入 `pnpm test`，需显式执行 `pnpm test:integration:wechat`（见 [`AGENTS.md`](./AGENTS.md)）。

### 正式发版

项目不自动修改版本或生成 `CHANGELOG.md`。维护者确保根目录与所有 workspace 版本一致后，推送严格等于根版本的 `v<version>` 标签，即可触发 GitHub Actions [Release 工作流](./.github/workflows/release.yml) 运行质量门禁、验证 `@elonzh/fafa` 压缩包与 `SHA256SUMS`、公开 [GitHub Release](https://github.com/elonzh/fafa/releases)，并通过 npm OIDC Trusted Publishing 自动发布到 npm。详见[构建与发布](https://elonzh.github.io/fafa/maintainers/releasing)。

## 项目规范与内部记录

- [开发约定（AGENTS.md）](./AGENTS.md)
- [领域语言（CONTEXT.md）](./CONTEXT.md)
- [架构决策记录（ADR）](./docs/adr/)
- [设计决策摘要](./docs/discovery/DECISION-SUMMARY.md)
