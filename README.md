# 发发 FaFa

[![CI](https://github.com/elonzh/fafa/actions/workflows/ci.yml/badge.svg)](https://github.com/elonzh/fafa/actions/workflows/ci.yml)
[![Documentation](https://github.com/elonzh/fafa/actions/workflows/docs.yml/badge.svg)](https://elonzh.github.io/fafa/)
[![Release](https://github.com/elonzh/fafa/actions/workflows/release.yml/badge.svg)](https://github.com/elonzh/fafa/releases)
[![npm](https://img.shields.io/npm/v/@elonzh/fafa)](https://www.npmjs.com/package/@elonzh/fafa)

用已有 Markdown 或 Obsidian 笔记预览微信公众号排版，导出 HTML / PDF / PNG 长图，并在预检与明确确认后安全送入微信公众号草稿箱。

单一 npm 包 `@elonzh/fafa` 提供 **命令行（CLI）** 与 **本机常驻多内容库 Web 工作台**；仓库另提供可独立安装的 **Agent Skills**，用于日常写作编排与主题视觉验收。

> 发发的远端终点永远是微信公众号草稿箱。项目没有 `publish` 命令，也不调用微信正式发布接口；最终发布必须在公众号后台人工完成。

- **文档站**：[快速上手](https://elonzh.github.io/fafa/guide/getting-started) · [本地 Web 工作台](https://elonzh.github.io/fafa/guide/web-workbench) · [CLI 参考](https://elonzh.github.io/fafa/reference/cli) · [项目配置](https://elonzh.github.io/fafa/reference/configuration) · [主题与图注](https://elonzh.github.io/fafa/reference/themes)

## 核心能力

- **本地内容库与 Obsidian 兼容**：直接管理一个或多个 Markdown 目录并遵循根 `.gitignore`；支持 Obsidian 笔记、标题、块与图片嵌入。
- **微信公众号稳定排版**：内置 7 套 CSS 主题（`default`、`minimal`、`warm`、`tech`、`elegant`、`green`、`official`）及项目自定义 CSS；构建期完成 Shiki（8 套代码主题）、Mermaid 静态图、LaTeX 公式、小程序声明式嵌入与 6 种图片图注策略。
- **本机常驻多内容库 Web 工作台**：默认监听 `http://127.0.0.1:47890`，支持浏览器、PWA 独立窗口或 Orca 内嵌标签页免解锁直连；外部编辑器（Orca、VS Code、Obsidian、Cursor、AI Agent）保存后通过 SSE 热刷新并保持滚动位置。
- **多格式离线导出**：复用共享构建结果导出 HTML、PDF（A4）与 PNG 长图，支持一次性 `day` / `night` 外观模式（夜间只切换外层画布，保持正文浅色且不反色图片）。
- **安全草稿投递与中英文双语**：正文图片（含 Mermaid、LaTeX 与小程序卡片封面）通过 `/cgi-bin/media/uploadimg` 上传，不污染永久素材库，仅封面写入永久素材；真实投递前强制预检并按构建哈希确认，支持原位更新同一草稿。

## 快速上手

需要 macOS、Windows 或 Linux 以及 **Node.js 22.12+**。使用本地素材时，校验、预览与导出可全程离线（若文章引用 HTTPS 远程图片，构建阶段会下载）；本地命令与草稿预检均不调用微信公众号接口。

### 1. 安装 `@elonzh/fafa`

```sh
npm install -g @elonzh/fafa
fafa --version
```

无需全局安装时，也可单次执行 `npx @elonzh/fafa --version`。

### 2. 初始化项目并完成首次校验、预览与导出

```sh
fafa init ./my-content
cd my-content
mkdir -p content/hello
```

准备一张封面图片 `content/hello/cover.png` 和源文稿 `content/hello.md`（FaFa 要求文章声明非空 `title`，并包含封面或至少一张正文/生成图片）：

```markdown
---
title: 你好，发发
author: 作者名
cover: ./hello/cover.png
---

# 你好，发发

这是我的第一篇微信公众号草稿。
```

随后运行校验、打开本地 Web 工作台或导出独立 HTML：

```sh
fafa --project . articles
fafa --project . check content/hello.md
fafa --project . export content/hello.md --format html
fafa ui . --article content/hello.md
```

> 若需要导出 PDF 或 PNG 长图，先运行 `fafa browser status` 检查本机 Chrome/Edge 或受控运行时；仅在明确需要下载受管理 Chromium 时运行 `fafa browser install`。

### 3. 安装常驻后台服务（可选）

如果希望本机浏览器随时直连 `http://127.0.0.1:47890`（无需每次在终端保持前台进程），可安装用户级后台服务：

```sh
fafa service install
fafa ui . --article content/hello.md --print-url
```

在 Orca 等带内嵌浏览器的环境中，可用一行命令直接打开目标文章标签页：

```sh
orca tab create --url "$(fafa ui . --article content/hello.md --print-url)" --focus
```

> 卸载 `@elonzh/fafa` 前，若曾安装用户服务，请先执行 `fafa service uninstall`。更多多内容库、PWA 独立窗口与服务管理见[本地常驻 Web 工作台指南](https://elonzh.github.io/fafa/guide/web-workbench)。

### 4. 配置公众号账号并安全投递草稿（可选）

`AppSecret` 从环境变量读取一次后以 `0600` 权限保存在用户配置目录（默认 macOS `~/Library/Application Support/fafa`，Linux/Windows `~/.config/fafa`，可通过 `--home` 或 `FAFA_HOME` 覆盖），不进入项目 Git：

```sh
export WECHAT_APP_SECRET='replace-me'
fafa account add --id main --name 主账号 --app-id wx123 --app-secret-env WECHAT_APP_SECRET
unset WECHAT_APP_SECRET

# 验证 Token 与草稿读取权限（不创建或修改草稿）
fafa account probe main

# 第一步：无副作用预检，查看动作、上传数量与 buildHash
fafa --project . draft push content/hello.md --account main --dry-run
```

确认预检结果后，再执行真实投递。交互终端中会等待明确确认；在脚本或非交互环境中，必须传入与预检一致的 `--confirm-hash <buildHash>`：

```sh
# 交互终端确认后写入草稿箱
fafa --project . draft push content/hello.md --account main

# 或在脚本 / Agent 中凭预检 buildHash 显式确认
fafa --project . draft push content/hello.md --account main --confirm-hash <buildHash>
```

### 5. 安装 Agent Skills（可选）

仓库在 `skills/` 目录提供可独立安装的 `fafa`（写作、校验、预览、导出与草稿工作流）与 `creating-fafa-themes`（主题设计与四象限视觉验收）两个 Agent Skill（使用前请先确保 `fafa --version` 可用）：

```sh
# 一次安装全部两个 Skill（全局）
npx skills add elonzh/fafa --global

# 或按需安装单个 Skill
npx skills add elonzh/fafa --skill fafa --global
npx skills add elonzh/fafa --skill creating-fafa-themes --global
```

不使用 `npx skills` 时，可将仓库中的 `skills/fafa` 与 `skills/creating-fafa-themes` 目录复制到 `~/.agents/skills/`。详见[安装指南](https://elonzh.github.io/fafa/guide/installation)。

## CLI 常用命令

所有命令支持全局选项 `--project <path>`、`--home <path>`、`--language <zh-CN|en>` 与 `--json`。完整参数、环境变量与退出码见 [CLI 参考](https://elonzh.github.io/fafa/reference/cli)。

| 命令                                                                                       | 作用                                     | 远端/副作用                |
| ------------------------------------------------------------------------------------------ | ---------------------------------------- | -------------------------- |
| `fafa ui [dir] [--article <path>] [--tab style\|deliver] [--print-url] [--port <n>] ...`   | 启动、复用工作台或输出直达链接           | 本机回环服务               |
| `fafa service install\|uninstall\|status\|start\|stop\|restart\|logs`                      | 管理用户级常驻后台服务                   | 用户会话服务               |
| `fafa init [directory]`                                                                    | 初始化项目配置 `fafa.config.yaml`        | 只写本地文件               |
| `fafa articles`                                                                            | 递归列出已发现的源文稿                   | 完全离线                   |
| `fafa check <article>`                                                                     | 校验源文稿并构建                         | 不调用微信（HTTPS 图除外） |
| `fafa render <article> [--out <path>]`                                                     | 输出独立 HTML 预览                       | 不调用微信（HTTPS 图除外） |
| `fafa export <article> [--format html\|pdf\|png] [--appearance day\|night] [--width <px>]` | 导出独立 HTML、PDF（A4）或 PNG 长图      | 不调用微信（HTTPS 图除外） |
| `fafa browser status\|install`                                                             | 检查或显式安装受控 Chromium 运行时       | `install` 下载运行时       |
| `fafa options`                                                                             | 输出内置主题、支持的代码主题、图注与项键 | 完全离线                   |
| `fafa draft push <article> [--account <id>] [--dry-run] [--confirm-hash <hash>]`           | 预检或确认后创建/原位更新草稿            | 非 dry-run 写微信草稿箱    |
| `fafa operations [--limit <n>]`                                                            | 查看本地操作记录                         | 离线只读                   |
| `fafa account add\|list\|remove\|probe`                                                    | 管理账号凭据与 Token/草稿读探测          | `probe` 调用微信读接口     |

## 源码开发与架构

参与仓库开发需要 Node.js 22.13+、pnpm 11 与 [Task](https://taskfile.dev/)：

```sh
pnpm install
task cli:build      # 源码直接运行 pnpm fafa 前需先构建内部 workspace
pnpm fafa --project examples/getting-started articles
pnpm check          # 全库检查与测试
task dev:install    # 构建并符号链接本地开发版 CLI 与 Skills
```

系统架构、模块职责与管线见 **[docs/architecture.md](./docs/architecture.md)**，长期工程与提交约定见 **[AGENTS.md](./AGENTS.md)**，发版流程见 **[构建与发布](https://elonzh.github.io/fafa/maintainers/releasing)**。
