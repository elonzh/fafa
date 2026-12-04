# 发发 FaFa

[![CI](https://github.com/elonzh/fafa/actions/workflows/ci.yml/badge.svg)](https://github.com/elonzh/fafa/actions/workflows/ci.yml)
[![Documentation](https://github.com/elonzh/fafa/actions/workflows/docs.yml/badge.svg)](https://elonzh.github.io/fafa/)
[![Release](https://github.com/elonzh/fafa/actions/workflows/release.yml/badge.svg)](https://github.com/elonzh/fafa/actions/workflows/release.yml)

发发是一个本地优先的自媒体内容工具箱：以 Markdown 和图片为权威来源，生成稳定的微信公众号 HTML，完成本地预览，并安全地创建或更新公众号草稿。

它提供 CLI、VS Code 扩展和 Orca 插件三个软件入口，并附带编排 CLI 和创建主题的 Codex Skills。所有入口复用同一套 TypeScript 应用核心、配置文件和 JSON 状态，不会各自实现一套渲染规则。CLI 适合终端与自动化，VS Code 扩展与 Orca 插件则把文章检查、微信预览、导出和草稿工作流直接带入工作区。

> 发发的远端终点永远是平台草稿。项目没有 `publish` 命令，也不调用微信正式发布接口；最终发布必须在公众号后台人工完成。

完整的安装、写作、配置和维护说明见公开文档站 [https://elonzh.github.io/fafa/](https://elonzh.github.io/fafa/)（源码位于 [`apps/docs/docs`](./apps/docs/docs)，英文文档位于 [`apps/docs/i18n/en`](./apps/docs/i18n/en)），由 GitHub Actions 自动构建并部署至 GitHub Pages。

## 当前能力

- 从一个或多个内容目录递归发现 front matter 声明文章标题的普通 Markdown 笔记，并遵循项目根目录 `.gitignore`。
- 解析 Markdown/GFM，拒绝原始 HTML、越界素材路径和不安全图片地址。
- 展开 Obsidian 整篇、标题、块和图片嵌入，并把内部链接安全降级为可读文字。
- 处理文章图片、共享图片和 HTTPS 远程图片；按微信正文或封面用途转码、压缩并以内容哈希缓存。
- 使用 CSS 主题渲染并在构建期转为全内联微信公众号 HTML，提供 7 个预置主题和项目自定义 CSS。
- 使用 Shiki 在构建期高亮围栏代码块，支持项目默认值和文章级 `codeTheme` 主题选择。
- 使用 MathJax 在构建期把行内与块级 LaTeX 公式转换为静态 PNG。
- 支持按 title、alt 或文件名生成图片图注，并允许项目默认值和文章级覆盖。
- CLI、VS Code 扩展和 Orca 插件默认提供简体中文界面，并完整支持英文界面。
- 将 Mermaid 围栏离线渲染为静态 PNG，并纳入普通素材的预览、哈希缓存和公众号上传流程。
- 生成包含 data URL 图片的离线 HTML 预览。
- 探测微信公众号 Token 与草稿接口能力。
- 正文图片通过图文图片接口上传且不写入永久素材库；封面单独上传为永久素材。首次创建草稿，后续原位更新由发发记录的同一草稿。
- 用构建哈希阻止“构建后内容已经变化”时继续投递。
- 通过 CLI JSON 协议、Codex Skills、VS Code 扩展或 Orca 插件操作。

共享 Markdown 片段使用 Obsidian 嵌入语法，并参与最终构建哈希；片段发生变化后，下一次构建和投递预检会得到新的结果。

```mermaid
flowchart LR
  SOURCE["Markdown front matter、正文与素材"] --> CHECK["离线校验"]
  CHECK --> RENDER["微信 HTML 与本地预览"]
  RENDER --> PLAN["草稿投递预检"]
  PLAN -->|"用户明确确认"| PUSH["创建或原位更新草稿"]
  PUSH --> REVIEW["公众号后台人工审核与发布"]
```

## 环境要求

- macOS、Windows 或 Linux
- Node.js 22.12 或更高版本
- pnpm 11（仅源码开发时需要）
- 一个具备草稿与素材接口权限的微信公众号测试账号，用于远端能力

离线 `check` 和 `render` 不需要微信账号或网络。

## 安装 CLI 与 Skills

### 安装生产版 CLI（npm）

```sh
npm install -g @elonzh/fafa
fafa --version
```

不需要全局安装时，也可单次运行 `npx @elonzh/fafa --version`。

### 安装 Agent Skills

仓库在 `skills/` 中提供 `fafa`（通用写作/预览/导出/草稿工作流）与 `creating-fafa-themes`（主题设计与四象限视觉验收）两个 Skill。先完成上方 CLI 安装，再通过 `skills` CLI 从 GitHub 安装：

```sh
# 一次安装全部两个 Skill（全局）
npx skills add elonzh/fafa --global

# 或按需安装单个 Skill
npx skills add elonzh/fafa --skill fafa --global
npx skills add elonzh/fafa --skill creating-fafa-themes --global
```

也可在安装前使用 `npx skills add elonzh/fafa --list` 查看可用 Skill，或加 `-a <agent>` 指定目标 Agent（如 `codex`、`claude-code`）；不使用 `npx skills` 时，可将 `skills/fafa` 与 `skills/creating-fafa-themes` 手动复制到 `~/.agents/skills/`。

## 快速开始

安装依赖并检查仓库：

```sh
pnpm install
pnpm check
```

仓库自带一个可离线构建的示例项目：

```sh
pnpm fafa --project examples/getting-started articles
pnpm fafa --project examples/getting-started check content/hello-fafa.md
pnpm fafa --project examples/getting-started check content/markdown-syntax.md
pnpm fafa --project examples/getting-started render content/hello-fafa.md
```

其中 `markdown-syntax.md` 覆盖标题、段落、粗体、斜体、删除线、行内代码、链接、硬换行、图片、引用、有序与无序列表、表格、Shiki 高亮代码、LaTeX 公式、Mermaid 图表和分隔线。

另一个示例目录本身就是 Obsidian vault，覆盖普通笔记、共享块和图片嵌入：

```sh
pnpm fafa --project examples/obsidian-vault articles
pnpm fafa --project examples/obsidian-vault check "文章/Obsidian 示例.md"
pnpm fafa --project examples/obsidian-vault render "文章/Obsidian 示例.md"
```

预览将写入：

```text
examples/getting-started/.fafa/previews/hello-fafa.html
```

初始化自己的项目：

```sh
pnpm fafa init /path/to/my-content
```

在项目目录中创建文章后，使用相同的 `check`、`render` 和 `draft push` 命令。安装为独立 CLI 后可把示例里的 `pnpm fafa` 直接替换成 `fafa`。

### 安装开发版本

完成 `pnpm install` 并安装 [Task](https://taskfile.dev/) 后，可将当前仓库的 CLI 和 Skills 以符号链接方式安装到用户目录：

```sh
task dev:install
```

该任务会构建 CLI，并创建以下链接：

```text
~/.local/bin/fafa       -> apps/cli/dist/bin.js
~/.agents/skills/fafa   -> skills/fafa
~/.agents/skills/creating-fafa-themes -> skills/creating-fafa-themes
```

确保 `~/.local/bin` 已加入 `PATH`。源码更新后，运行 `task cli:build` 即可更新 CLI；Skills 直接指向仓库，无需重新安装。卸载时运行：

```sh
task dev:uninstall
```

也可以单独管理两部分：

```sh
task dev:install:cli
task dev:uninstall:cli
task dev:install:skill
task dev:uninstall:skill
```

安装和卸载任务不会覆盖或删除同名的普通文件，也不会删除指向其它位置的符号链接。

`task dev:install` 面向源码开发的快速循环，只构建独立 CLI；VS Code 扩展使用下文的 `task vscode:verify` 单独验证。

## 内容结构

```text
my-content/
├── fafa.config.yaml
├── themes/
│   └── brand.css                 # 可选的项目主题
├── shared/                       # 可选的项目级共享图片
└── content/
    ├── my-article.md             # 正文与账号无关的文章元信息
    └── my-article/
        ├── cover.png
        └── diagram.svg
```

项目配置：

```yaml
version: 1
contentDirs:
  - content
defaults:
  theme: default
  codeTheme: github-light
  imageCaption: none
  author: 作者名
```

`contentDirs` 可以配置多个项目内目录，每个目录都会递归发现 Markdown。省略该字段时，默认使用 `fafa.config.yaml` 所在目录。项目根目录存在 `.gitignore` 时，FaFa 会用它过滤文章自动发现和 VS Code 文件变化刷新；CLI 显式指定的 Markdown 与文稿显式引用的本地素材仍可正常处理。

标题、作者、摘要、封面、原文链接、评论设置和单篇主题都保存在 Markdown front matter：

```markdown
---
id: my-article
title: 微信文章标题
author: 作者名
cover: ./my-article/cover.png
summary: 显示在分享卡片和草稿列表中的摘要
sourceUrl: https://example.com/original
comments:
  open: false
  fansOnly: false
theme: default
codeTheme: github-light
imageCaption: alt-first
---

# 正文标题

![示意图](./my-article/diagram.svg "构建流程")
```

文章元信息描述文章本身，不得包含 `account`、`accountId` 或 `accounts`。同一篇文章可以在投递时选择不同公众号账号，所有账号使用同一份正文和元信息；草稿回执、素材缓存和远端 ID 仍由 FaFa 在内部状态中按账号隔离。

## CSS 主题

FaFa 内置 7 个主题：`default`（经典蓝）、`minimal`（极简黑白）、`warm`（暖橙人文）、`tech`（科技青）、`elegant`（雅致金棕）、`green`（自然绿）和 `official`（公文红）。`official` 使用近黑正文、居中标题和克制的深红规则线，适合通知、报告、政策解读和机构文章；它提供的是正式公文气质，不是党政机关公文格式标准模板。通过 CLI 查看并设置项目默认主题：

```sh
fafa theme list
fafa --project /path/to/project theme set --preset official
```

自定义主题是项目内的普通 CSS 文件。设置后，`fafa.config.yaml` 的 `defaults.theme` 保存项目相对路径；文章 front matter 中的 `theme` 可覆盖项目默认值：

```sh
fafa --project /path/to/project theme set --file themes/brand.css
```

CSS 直接面向渲染阶段的稳定语义 class，可使用层级、相邻元素、属性选择器和 CSS 自定义属性：

```css
.fafa-article {
  --brand: #7c3aed;
  color: #29213a;
}

.fafa-heading-2 {
  border-left: 4px solid var(--brand);
  color: #5b21b6;
}

.fafa-heading-2 + .fafa-paragraph {
  margin-top: 0.75em;
}

.fafa-paragraph span[leaf] {
  text-decoration-color: var(--brand);
}
```

主要选择器包括 `.fafa-article`、`.fafa-paragraph`、`.fafa-heading-1` 至 `.fafa-heading-6`、`.fafa-quote`、`.fafa-code-block`、`.fafa-inline-code`、`.fafa-list`、`.fafa-link`、`.fafa-image`、`.fafa-image-figure`、`.fafa-image-caption`、`.fafa-math-inline`、`.fafa-math-block`、`.fafa-table` 和 `.fafa-table-cell`。完整示例见 [`examples/getting-started/themes/brand.css`](./examples/getting-started/themes/brand.css)。

构建时会应用 CSS 级联、解析自定义属性、把结果写入每个元素的 `style`，再移除临时 class 并运行微信硬规则校验。主题文件必须位于项目内；由于最终结果必须完全内联，`@import`、媒体查询、字体与动画 at-rule、外部 `url()`、固定定位和 Grid 会作为配置错误拒绝。

创建或改进主题时使用 [`creating-fafa-themes`](./skills/creating-fafa-themes/SKILL.md) Skill。它会生成覆盖长短段落、标题、引用、列表、表格、代码、图片、Mermaid 和 LaTeX 的标准样稿，并要求分别导出和实际查看 390 CSS px 与 760 CSS px 长图。CSS 校验或 HTML 成功不足以证明视觉质量；浏览器不可用时视觉验收保持未完成。

## 代码高亮、LaTeX 与 Mermaid

带语言标识的围栏代码由 Shiki 在离线构建阶段高亮。内置代码主题包括 `github-light`、`min-light`、`light-plus`、`rose-pine-dawn`、`github-dark`、`nord`、`one-dark-pro` 和 `dracula`：

```sh
fafa code-theme list
fafa --project /path/to/project code-theme set --preset nord
```

项目默认值保存在 `defaults.codeTheme`，文章 front matter 中的 `codeTheme` 可单独覆盖。高亮结果被转换为微信兼容的内联颜色和 `leaf` 文本节点，最终 HTML 不加载 Shiki 脚本。

语言标识为 `mermaid` 的围栏代码会离线转换为 PNG：

````markdown
```mermaid FaFa 构建流程
flowchart LR
  A[Markdown] --> B[离线构建] --> C[公众号草稿]
```
````

当前支持流程图、时序图、类图、状态图、ER 图和 XY 图。图表主题跟随所选 Shiki 代码主题，生成结果作为普通正文图片参与构建哈希、data URL 预览、素材缓存和公众号上传。无论本地预览还是最终草稿都不依赖 Mermaid 浏览器脚本或远程渲染服务。

行内 LaTeX 公式使用 `$...$`，块级公式使用独占一段的 `$$...$$`：

```markdown
质能方程 $E = mc^2$ 会和正文保持在同一行。

$$
x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}
$$
```

FaFa 使用 MathJax 的基础、AMS 和 `newcommand` 能力，在离线构建阶段生成透明 PNG；行内公式保留基线对齐，块级公式居中显示。公式图片与 Mermaid 图表一样参与构建哈希、data URL 预览、素材缓存和公众号上传。最终 HTML 不包含 MathJax 脚本、字体、内嵌 SVG 或 LaTeX 运行时；`\require`、外部链接和其它需要动态扩展的公式会作为校验错误拒绝。

## 图片图注

独占一行的 Markdown 图片和 Mermaid 图表可以显示图注。FaFa 支持 `title-first`、`alt-first`、`title-only`、`alt-only`、`filename` 和 `none` 六种模式；优先模式会在首选字段为空时回退到另一字段。项目默认值保存在 `defaults.imageCaption`，文章 front matter 中的 `imageCaption` 可单独覆盖：

```sh
fafa image-caption list
fafa --project /path/to/project image-caption set --mode alt-first
```

图注来自 Markdown 源文稿，不会反向读取平台 HTML。行内混排图片不生成块级图注，以免破坏段落结构。

## Obsidian vault

Obsidian vault 是本地 Markdown 文件夹，FaFa 内容库可以直接使用同一个目录。在已有 vault 中运行 `fafa init` 时可以省略 `contentDirs`，FaFa 默认递归发现配置文件所在目录中的笔记，不会修改已有笔记或 Obsidian 配置。

普通 Obsidian 笔记在 front matter 声明非空 `title` 后即成为 FaFa 文章；没有文章标题的其它笔记仍可作为共享片段，但不会出现在文章列表：

```text
my-vault/
├── .obsidian/
├── .fafa/                              # FaFa 预览、缓存与状态
├── fafa.config.yaml
├── 文章/
│   ├── 我的文章.md
│   └── cover.png
└── 共享片段/
    └── 关注引导.md
```

支持的 Obsidian 语法：

```markdown
![[共享片段/关注引导]]
![[共享片段/关注引导#关注我们]]
![[共享片段/关注引导#^follow-us]]
![[cover.png|封面图]]

参见 [[选题方法|延伸阅读]]。
```

- 整篇、标题和块嵌入会在渲染前递归展开，并检测缺失、歧义和循环引用。
- 图片嵌入会转为 FaFa 素材，路径仍限制在 vault 根目录内。
- 普通内部链接无法在微信中跳转到本地笔记，因此保留别名或标题文字，不生成失效链接。

## CLI

所有命令都接受全局参数 `--project <path>`、`--home <path>`、`--language <locale>` 和 `--json`。使用 `--json` 时，stdout 只输出一个稳定协议对象，诊断写入 stderr。

| 命令                                  | 作用                    | 网络/副作用      |
| ------------------------------------- | ----------------------- | ---------------- |
| `fafa init [directory]`               | 初始化项目              | 只写本地文件     |
| `fafa articles`                       | 列出源文稿              | 离线，不调用平台 |
| `fafa theme list/set`                 | 查看或设置 CSS 主题     | 离线，写项目配置 |
| `fafa code-theme list/set`            | 查看或设置 Shiki 主题   | 离线，写项目配置 |
| `fafa image-caption list/set`         | 查看或设置图片图注      | 离线，写项目配置 |
| `fafa check <article>`                | 校验并构建              | 完全离线         |
| `fafa render <article>`               | 写出本地 HTML 预览      | 完全离线         |
| `fafa draft push <article> --dry-run` | 列出创建/更新与素材计划 | 无远端调用       |
| `fafa draft push <article>`           | 创建或更新平台草稿      | 写微信草稿与素材 |
| `fafa operations`                     | 查看本地操作记录        | 离线只读         |
| `fafa account add/list/remove/probe`  | 管理账号和探测权限      | `probe` 调用微信 |

从 stdin 检查或渲染时，必须用 `--source-path` 指向内容库中已有的源文稿；FaFa 使用它确定素材基准和文章身份，但正文与 front matter 取自 stdin：

```sh
generate-article | fafa --project /path/to/project --json check - \
  --source-path /path/to/project/content/my-article.md
```

稳定退出码：

| 退出码 | 含义                         |
| ------ | ---------------------------- |
| `0`    | 成功                         |
| `2`    | 命令用法、项目或配置错误     |
| `3`    | 内容校验、素材或过期构建错误 |
| `4`    | 账号或凭据缺失               |
| `5`    | 微信接口或草稿交付失败       |
| `1`    | 未分类的内部错误             |

## 微信账号与凭据

AppID 与 AppSecret 一起保存在 FaFa 用户配置目录的 `config.json`。FaFa 原子写入该文件并使用 `0600` 权限；`account list`、CLI JSON 和 VS Code 扩展返回值始终移除 AppSecret。

为避免 Secret 出现在 shell 历史中，CLI 从指定环境变量读取一次，然后写入配置：

```sh
export WECHAT_SECRET='replace-me'
fafa account add --id main --name 主账号 --app-id wx123 \
  --app-secret-env WECHAT_SECRET
unset WECHAT_SECRET
```

用户配置结构如下：

```json
{
  "version": 1,
  "defaultAccount": "main",
  "accounts": [
    {
      "id": "main",
      "platform": "wechat",
      "name": "主账号",
      "appId": "wx123",
      "appSecret": "replace-me",
      "test": false
    }
  ]
}
```

默认位置在 macOS 的 `~/Library/Application Support/fafa/config.json`；可用全局参数 `--home` 或环境变量 `FAFA_HOME` 指定其它用户配置目录。该文件包含明文 AppSecret，不应提交到内容库或 Git。

先做只读探针，再做草稿预检和投递：

```sh
fafa --json account probe main
fafa --json --project /path/to/project draft push content/my-article.md --account main --dry-run
fafa --json --project /path/to/project draft push content/my-article.md --account main
```

微信账号类型、认证状态、接口权限和 IP 白名单会影响真实结果；请优先用测试账号验证。

## 国际化

FaFa 当前支持 `zh-CN` 和 `en` 两种界面语言。语言只影响软件界面、帮助文本和主题/图注说明，不会改写 Markdown 正文、front matter、稳定命令 ID、配置字段或构建结果。

- VS Code 扩展跟随 VS Code 的 Display Language。命令、视图、设置说明、通知和预览悬浮菜单会一起切换。
- CLI 优先使用 `--language en|zh-CN`，其次读取 `FAFA_LANGUAGE`，再回退到 `LC_ALL`、`LC_MESSAGES` 或 `LANG`：

```sh
fafa --language en --help
fafa --language zh-CN image-caption list
FAFA_LANGUAGE=en fafa theme list
```

JSON 协议中的 `command`、ID、状态和配置引用保持稳定；其中面向用户展示的名称与说明会按所选语言返回。

### 真实微信集成测试

真实集成测试默认不进入 `pnpm test`，必须显式运行：

```sh
pnpm test:integration:wechat
```

测试默认从 Git 忽略的 `.fafa/integration-home/config.json` 读取 `wechat-test` 账号，也可用 `FAFA_WECHAT_INTEGRATION_HOME` 和 `FAFA_WECHAT_INTEGRATION_ACCOUNT` 指定其它本地用户配置与账号。配置文件必须保持 `0600`，AppSecret 不得写入源码、环境示例或测试输出。

测试会探测 Token 与草稿权限，把示例 SVG 经 FaFa 素材管线转换后上传为永久图片，创建并更新一篇草稿，最后删除草稿和永久素材。任一清理步骤失败都会使测试失败，避免把测试数据静默留在公众号后台。

## VS Code 扩展

扩展位于 [`apps/vscode`](./apps/vscode)，直接复用 `@fafa/application`，不要求另外安装 `fafa` 命令。扩展不维护单独的内容库列表，而是以 VS Code 当前打开的目录或多根工作区为唯一管理边界；每个可用目录的根部包含 `fafa.config.yaml`。活动栏会出现“发发 FaFa”：

- 单目录窗口的“源文稿”视图直接列出可投递文稿；多根工作区才按 workspace folder 分组。
- 初始化命令只作用于当前已打开的 workspace folder，不递归发现嵌套项目，也不选择或维护工作区之外的目录。
- 预览右下角的悬浮菜单可切换文章主题、执行草稿预检并同步到公众号草稿；主题选择写入文章 `theme` front matter。
- Markdown 编辑器与预览支持双向同步滚动，资源管理器、编辑器和“源文稿”视图提供右键操作。
- 校验结果写入 Problems，保存可投递源文稿时默认自动更新。
- 微信预览使用禁用脚本并设置严格 CSP 的 Webview；保存正文、共享片段、素材或主题后可自动重建。
- “公众号账号”与 CLI 共享用户配置和凭据，可添加、编辑、移除并探测 Token 与草稿接口。
- 草稿投递始终先运行无副作用预检，展示创建/更新与素材数量，再通过模态确认执行；扩展没有正式发布能力。
- “最近操作”读取同一份 `.fafa/state.json`，可查看投递状态和错误回执。
- 未信任工作区只允许打开源文稿；校验、预览、主题处理与草稿投递必须先启用 VS Code Workspace Trust。
- 扩展清单与运行时界面均跟随 VS Code Display Language，当前完整支持简体中文和英文。

构建扩展：

```sh
task vscode:build
```

为当前操作系统和 CPU 架构生成并验证平台专用 VSIX：

```sh
task vscode:verify
```

产物写入 `release/fafa-vscode-<version>-<platform>-<arch>.vsix`。VSIX 已包含预置主题和当前平台的 Sharp 原生素材管线；验证任务会解包产物并实际执行一次 PNG 转换。可在 VS Code 的“扩展：从 VSIX 安装…”中选择该文件。跨平台发行时必须分别在目标平台构建对应 VSIX。

正式版本由 GitHub Actions 标签流水线自动创建：维护者推送与根版本严格一致的 `v<version>` 标签后，四个平台 runner 分别原生验证 VSIX，校验脚本生成 `SHA256SUMS`，并只在全部附件上传完成后公开 [GitHub Release](https://github.com/elonzh/fafa/releases)。流水线不自动修改版本或创建标签。

## Codex Skills

通用操作 Skill 位于 [`skills/fafa`](./skills/fafa)，主题创建与评审 Skill 位于 [`skills/creating-fafa-themes`](./skills/creating-fafa-themes)。使用 `task dev:install:skill` 将两者链接到 Codex 的 skills 目录，并确保 `fafa` CLI 在 PATH 中。

`fafa` Skill 会按以下顺序编排现有命令：

1. 修改 Markdown front matter、正文或素材。
2. `check --json`，修复全部阻塞诊断。
3. `render --json`，提供本地预览。
4. `draft push --dry-run --json`，确认影响范围。
5. 仅在用户明确要求时执行真实 `draft push`。

`creating-fafa-themes` Skill 复用相同 CLI 和共享渲染层，通过标准样稿、390px/760px PNG 与实际图片查看约束主题质量。两个 Skill 都不复制核心规则，也不会寻找隐藏的正式发布入口。

## 架构

```mermaid
flowchart LR
  TERMINAL["终端 fafa"] --> CLI["CLI 入口"]
  SKILL["Codex Skills"] --> CLI
  VSCODE["VS Code 扩展"] --> APP
  CLI --> APP["应用服务"]
  THEMES["预置 CSS 主题"] --> RENDERER
  APP --> FILES["Markdown 与素材"]
  APP --> STATE["FaFa 内部状态"]
  APP --> MARKDOWN["Markdown AST"]
  MARKDOWN --> ASSETS["素材管线"]
  ASSETS --> RENDERER["微信渲染器"]
  APP --> CONFIG["配置与凭据"]
  APP --> ADAPTER["FaFa 微信适配器"]
  ADAPTER --> CLIENT["公众号请求客户端"]
  CLIENT --> DRAFT["微信公众号草稿"]
```

- `packages/domain`：平台中立类型、诊断和稳定错误码。
- `packages/config`：项目、文章元信息、账号凭据、Obsidian 笔记发现和安全路径。
- `packages/markdown`：Markdown AST、Obsidian 嵌入展开、素材发现和安全检查。
- `packages/assets`：远程下载保护、格式识别、转码、压缩和内容哈希。
- `packages/renderer-wechat`：预置与项目 CSS 主题、级联内联、硬规则校验和构建哈希。
- `packages/wechat-client`：项目无关的公众号请求、Token 抽象、素材和草稿 API；不依赖其他 FaFa 包。
- `packages/wechat-adapter`：文件 Token 缓存、FaFa 错误转换和默认客户端装配；无正式发布 API。
- `packages/application`：离线构建、幂等交付、JSON 状态映射和操作记录。
- `apps/cli`、`apps/vscode`：命令行与编辑器入口，共享同一应用核心。

## 开发与验证

```sh
pnpm format
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm check
pnpm peers check
```

仓库统一使用 Oxc 工具链：Oxfmt 负责格式化，Oxlint 负责 JavaScript、TypeScript、React 与可访问性规则检查。

仓库使用 [prek](https://prek.j178.dev/) 管理 `pre-commit` 与 `commit-msg` 钩子。确保 `prek` 已加入 `PATH` 后安装钩子：

```sh
pnpm prek:install
```

提交前会自动运行依赖 catalog、格式、静态检查和类型检查；提交信息必须使用 Conventional Commits 中文标题，并在正文中完整填写“变更”和“验证”。手动检查全部文件或卸载钩子：

```sh
pnpm prek:run
pnpm prek:uninstall
```

完整开发与提交约定见 [`AGENTS.md`](./AGENTS.md)。新增重要产品边界、架构规则、安全限制或验证流程时，应在同一批改动中更新该文件。

仓库支持任意 pnpm 11.x，不绑定具体小版本。所有第三方依赖版本统一声明在 `pnpm-workspace.yaml` 的默认 catalog 中，各 `package.json` 只使用 `catalog:`；FaFa workspace 内部依赖继续使用 `workspace:*`。`catalogMode: strict` 会阻止 `pnpm add` 绕过 catalog，`pnpm catalog:check` 和 `pnpm check` 还会检查手工修改的 manifest。

FaFa 在固定的内部位置原子保存操作记录、草稿回执和素材上传缓存；该位置不属于项目配置。Markdown front matter、正文、共享片段和素材始终是内容权威来源。

## 设计与实施文档

- [设计决策摘要](./docs/discovery/DECISION-SUMMARY.md)
- [产品与架构问卷](./docs/discovery/QUESTIONNAIRE.md)
- [第二轮边界问卷](./docs/discovery/QUESTIONNAIRE-ROUND-2.md)
- [领域语言](./CONTEXT.md)
- [架构决策记录](./docs/adr/)
