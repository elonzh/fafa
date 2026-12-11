# 发发 FaFa 架构设计

发发（FaFa）是一个本地优先的微信公众号 Markdown 排版、预览、导出与草稿投递工具箱。仓库采用 **pnpm Monorepo（`apps/` + `packages/`）**，对外交付单一 npm 包 **`@elonzh/fafa`**（同时包含 CLI 与内置本机常驻 Web 工作台），并在仓库 `skills/` 目录提供可独立安装的 **Agent Skills**。

本文档是仓库**唯一的架构文档**，维护当前生效的架构边界、模块职责、核心管线与工程契约。面向用户的使用说明与参考手册位于独立公开文档站（`apps/docs`）。

---

## 1. 架构原则与产品边界

- **本地内容为唯一权威来源**：Markdown front matter、正文、Obsidian 共享片段与本地素材始终留在用户内容库目录中，绝不以平台 HTML 反向覆盖源文稿。文章元信息必须与公众号账号无关（禁止写入 `account`、`accountId` 或 `accounts`）。
- **远端终点仅限草稿箱**：不存在 `publish` 命令或正式发布接口；真实草稿写入前必须先执行无副作用预检（`draft push --dry-run` / `POST /api/libraries/:libraryId/draft/plan`），并在共享应用层通过 `DraftPushConfirmation` 强制校验用户已明确确认且目标文章的 `buildHash`、真实 `appId` 与动作未变化后才允许执行上传与草稿写入。最终发布始终在微信公众号后台人工完成。
- **单一发行包与共享应用核心**：所有入口（CLI、本地 Web 工作台、Agent Skills）复用 `packages/application` 及其下层领域能力，不得各自复制渲染、校验、素材处理、导出或草稿逻辑；不维护 Electron、桌面应用、VS Code 扩展或 Orca 插件。
- **构建期全内联与零运行时依赖**：CSS 主题（级联与自定义属性解析）、Shiki 代码高亮（Oniguruma/WASM 引擎）、Mermaid 静态 PNG 栅格化（仅对 `<style>` 与标签属性实体化 CSS 变量与 `color-mix()`）、受限 MathJax 行内/块级 LaTeX 转静态 PNG 与图片图注全部在构建阶段完成；最终微信公众号 HTML 不含脚本、外部样式、内嵌 SVG、LaTeX 源码或临时 class。使用本地素材时全程离线；引用 HTTPS 远程图片时在构建期下载并受私有地址段与流式字节上限保护。
- **微信素材接口分离**：正文图片（含普通配图、Mermaid、LaTeX 与小程序卡片封面图）使用 `/cgi-bin/media/uploadimg`，仅缓存返回 URL，不污染永久素材库；只有草稿封面使用永久素材接口并缓存 `media_id`。
- **多内容库隔离与本地状态分离**：内容库登记表保存在用户目录 `<FAFA_HOME>/libraries.json`，账号凭据（含 `appSecret`）以 `0600` 权限原子写入 `<FAFA_HOME>/config.json`（所有读接口剥离明文密钥），Token 按账号隔离存储于 `<FAFA_HOME>/tokens/<hash>.json`；单库预览、草稿回执、素材缓存与操作记录统一保存在 Git 忽略的 `<project>/.fafa/` 目录。
- **视图状态与导出边界**：预览宽度、日间/夜间外层诊断模式、界面语言及一次性导出选项（格式、外观、PNG 宽度）均不得写入 front matter、项目配置或最终微信 HTML；夜间模式只切换外层画布与界面控件，文章正文容器保持浅色且不反色任何图片、Mermaid 与 LaTeX 静态图。
- **按需受控浏览器运行时**：PDF/PNG 导出仅依赖 `playwright-core`，不捆绑也不自动下载 Chromium；严格按显式 `--browser-path` → `<FAFA_HOME>/browsers/` 版本匹配受管理运行时 → 系统 `chrome`/`msedge` stable channel 顺序解析（受管理运行时损坏启动失败时可回退至系统浏览器），所有启动强制 `chromiumSandbox: true`。

---

## 2. 领域语言

| 术语           | 定义                                                                                                                                                                              |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **内容库**     | 由 `fafa.config.yaml` 界定、包含源文稿、共享片段与素材的本地目录集合，可直接作为 Obsidian vault。                                                                                 |
| **源文稿**     | 带有非空 `title` front matter、作为文章权威来源的普通 Markdown 文件。                                                                                                             |
| **共享片段**   | 通过 Obsidian `![[...]]` 语法被多篇源文稿引用、在构建期展开并参与构建哈希的 Markdown 单元。                                                                                       |
| **素材**       | 文章引用的非文本内容，分为文章本地素材、内容库共享素材与 HTTPS 远程素材（以及构建期生成的 Mermaid/LaTeX PNG 与小程序卡片封面）。                                                  |
| **文章元信息** | 保存于源文稿 front matter 的账号无关描述信息（标题、作者、摘要、封面、原文链接、评论设置、单篇样式覆盖）。                                                                        |
| **渲染产物**   | 源文稿、共享片段、素材与主题共同决定的一次微信兼容 HTML 及对应确定性构建哈希。                                                                                                    |
| **平台草稿**   | 已进入目标微信公众号草稿箱但尚未正式发布的远端草稿；重复投递按本地 `state.json` 回执原位更新同一草稿。                                                                            |
| **本地状态**   | 存放在 `.fafa/` 中的运行产物：`.fafa/previews/` 与 `.fafa/exports/` 可随时清理重建；`.fafa/state.json` 保存草稿回执与素材缓存映射，删除后下一次投递将无法关联旧草稿并会新建草稿。 |

---

## 3. 系统架构总览

包依赖关系（实际 workspace 依赖图，无环）：

```mermaid
flowchart LR
  TERMINAL["终端 CLI"] --> CLI["apps/cli"]
  SKILL["Agent Skills\nskills/fafa · creating-fafa-themes"] --> CLI
  BROWSER["浏览器 / PWA / Orca 内嵌标签"] --> WEB["apps/web\nReact 19 + Vite + TanStack"]
  WEB --> SERVER["packages/web-server\n127.0.0.1 HTTP/SSE + 多库池"]
  CLI --> SERVER
  CLI --> APP["packages/application"]
  SERVER --> APP
  APP --> CONFIG["packages/config"]
  APP --> MARKDOWN["packages/markdown"]
  APP --> ASSETS["packages/assets"]
  APP --> RENDERER["packages/renderer-wechat"]
  RENDERER --> MARKDOWN
  APP --> EXPORTER["packages/exporter"]
  APP --> ADAPTER["packages/wechat-adapter"]
  ADAPTER --> CLIENT["packages/wechat-client"]
  CLIENT --> DRAFT["微信公众号草稿箱"]
```

---

## 4. 代码模块与包职责

| 目录 / 包                  | 职责边界                                                                                                                                                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/domain`          | 平台中立领域类型、诊断结构、稳定错误码与 `FaFaError`。                                                                                                                                                                                       |
| `packages/i18n`            | 界面语言规范化（`zh-CN` 默认 / `en`）、安全模板插值与共享本地化工具。                                                                                                                                                                        |
| `packages/config`          | `fafa.config.yaml` 加载与精确目录加载（含 `miniprograms` 别名表）、`contentDirs` 递归发现、根 `.gitignore` 过滤、规范路径 `realpath` 越界校验、跨进程文件锁、多内容库注册表（`libraries.json`）、YAML AST front matter 读写与账号凭据管理。  |
| `packages/markdown`        | Markdown/GFM AST 解析（含引用式链接/图片与任务列表）、Obsidian 整篇/标题/块/图片嵌入展开（含缺失、歧义与循环检测）、内部链接降级、小程序卡片/链接解析、素材发现与原始 HTML / 危险 URL 拦截。                                                 |
| `packages/assets`          | 远程 HTTPS SSRF 防护与流式字节限流下载、图片格式识别、按正文/封面用途转码压缩与内容哈希缓存。                                                                                                                                                |
| `packages/renderer-wechat` | 7 套内置 CSS 主题（唯一权威来源 `themes/`）、自定义主题校验、级联解析与变量实体化全内联、Shiki（Oniguruma/WASM，8 套主题）、Mermaid/MathJax 静态 PNG 转换、微信小程序双态渲染与 5:4 封面预警、结构化微信 HTML 校验、图片图注策略与构建哈希。 |
| `packages/exporter`        | 复用共享构建结果的独立 HTML、PDF（A4）与 PNG 长图导出、UTF-8 字节安全的跨平台 Unicode 默认文件名规范化与受控 Chromium 运行时探测/安装/回退。                                                                                                 |
| `packages/wechat-client`   | 项目无关的微信公众号请求客户端、30 秒超时与单次 Token 并发刷新合并、过期错误码自动重刷重试、图文图片/永久素材与草稿箱 CRUD API（无其他内部依赖，无正式发布接口）。                                                                           |
| `packages/wechat-adapter`  | 按账号隔离的原子文件 Token 缓存（`<FAFA_HOME>/tokens/<hash>.json`）、微信错误向 FaFa 稳定错误码映射与默认客户端装配。                                                                                                                        |
| `packages/application`     | 编排构建、校验诊断、预览生成、共享 `DraftPushConfirmation` 门禁、跨进程草稿锁与不确定创建状态恢复、上传前正式 HTML 硬校验、按真实 `appId` 隔离的 `.fafa/state.json` 持久化与操作日志。                                                       |
| `packages/web-server`      | 严格绑定 `127.0.0.1` 的 HTTP/SSE 服务端、按 `libraryId` 隔离的运行时池（内存预览缓存与代际失效控制）、`fs.watch` + `.gitignore` 文件监听、直达 URL 构造与跨平台用户级后台常驻服务管理（launchd / systemd / Task Scheduler）。                |
| `apps/web`                 | 本地多内容库 Web 工作台静态 SPA（React 19 + Tailwind CSS v4 + TanStack Router/Query + 自托管 Geist 字体 + PWA），零外部 CDN 依赖。                                                                                                           |
| `apps/cli`                 | 命令行入口（`fafa`）与 `@elonzh/fafa` 单包发行脚本（ESM 打包内联 `@fafa/*`、从 catalog 解析第三方运行时依赖、内嵌主题 CSS 与 `apps/web/dist`）。                                                                                             |
| `apps/docs`                | 唯一公开文档站（Docusaurus 中英文双语 + 本地搜索 + 非 root Nginx 容器镜像），严格排除内部工程文档。                                                                                                                                          |
| `skills/`                  | 配套 Agent Skills：`fafa`（日常写作、预览、导出与草稿投递）与 `creating-fafa-themes`（主题契约与日间/夜间、390px/760px 四象限视觉验收）。                                                                                                    |

---

## 5. 核心渲染、导出与草稿投递管线

```mermaid
flowchart LR
  A["1. 发现与解析\ncontentDirs + .gitignore\nfront matter + Obsidian 嵌入"] --> B["2. 富内容与素材管线\n图片转码压缩 · Shiki\nMermaid/LaTeX -> 静态 PNG"]
  B --> C["3. 主题内联与硬校验\nCSS 级联/变量全内联\n移除临时 class · 生成构建哈希"]
  C --> D1["本地预览 / 独立导出\nHTML · PDF(A4) · PNG 长图"]
  C --> D2["草稿预检 (dry-run)\n比对本地回执与素材缓存"]
  D2 -->|"confirmed + buildHash/appId/action 一致"| E["草稿投递\n加文件锁 · 预校验正式 HTML\n正文图 uploadimg · 封面永久素材\n创建或原位更新草稿"]
```

- **构建哈希与确认门禁**：源文稿、展开后的共享片段、本地/远程素材、主题、代码高亮与解析后的小程序嵌入配置共同决定 `buildHash`。共享写入入口在读取最新配置并构建后、任何远端上传之前，必须校验 `confirmed === true` 以及 `expectedBuildHash`、`expectedAppId`、`expectedAction` 完全一致，并先对占位 URL 组成的正式微信 HTML 做无副作用硬校验，避免上传后再失败。
- **幂等原位更新与并发锁**：`.fafa/state.json` 按真实 `appId` 隔离保存草稿 `media_id` 回执与素材上传缓存；真实投递对 `(projectRoot, appId, articleId)` 加跨进程文件锁并在写入前记录不确定创建状态（`pendingCreates`），绝不在更新失败或并发首投时静默创建重复草稿。
- **预览缓存与落盘边界**：CLI `render` 默认写入 `.fafa/previews/`；Web 工作台预览由每个 `LibraryRuntime` 在内存缓存，导出默认通过浏览器下载（勾选「同步保存到文章同目录」时才写入源文稿所在目录，且拒绝覆盖符号链接）。
- **跨平台导出文件名**：CLI 与 Web 工作台复用 `packages/exporter` 共享规则，保留规范化后的 Unicode 文章 ID，按 UTF-8 字节上限截断并附加稳定短哈希，替换非法字符并规避 Windows 保留名；夜间导出附加 `-night` 后缀。

---

## 6. 本地常驻 Web 工作台与安全边界

- **网络与请求安全**：服务端严格监听字面量 `127.0.0.1`（默认端口 `47890`，支持 `--port`），不输出跨站 CORS 响应头。所有请求必须通过 `Host` 白名单校验；`/api/health` 仅经 `Host` 校验用于本机健康探测与实例 `instanceId` 核验；其余 `/api/*` 请求在携带 `Origin` 或 `Sec-Fetch-Site` 时校验与当前 `Host` 同源，写请求额外要求自定义防 CSRF 头（`X-FaFa-Request`）。本机任意浏览器、PWA 窗口或 Orca 内嵌标签页可直接访问，免额外解锁门槛。
- **内容库隔离与用户目录共享边界**：
  - 按 `libraryId` 严格隔离的资源与路由：`/libraries/<libraryId>?article=<path>[&tab=deliver]`、文章树、预览缓存、配置与单篇样式读写、导出、草稿预检与投递（`/api/libraries/:libraryId/draft/plan`、`/draft/push`）、操作日志以及 SSE 事件流。
  - 由用户目录 `<FAFA_HOME>` 共享的全局 API：内容库登记表（`/api/libraries`）、公众号账号管理（`/api/accounts`）、浏览器运行时状态/安装（`/api/browser`）与引导信息（`/api/bootstrap`）。
- **外部编辑实时同步**：每个内容库维护独立 `LibraryRuntime` 与基于 `.gitignore` 过滤的 `fs.watch` 监听器；Markdown 变更采用保守的全库预览失效策略（确保编辑 Obsidian 被嵌入笔记时宿主文章同样热刷新），外部保存后通过 SSE 推送 `article.updated` / `articles.changed` / `config.changed` 实现保滚动位置刷新。
- **单行智能体直达链路**：`fafa ui [dir] [--article <path>] [--tab style|deliver] --print-url` 自动复用运行中的服务、唤醒已安装用户服务或拉起分离式后台进程，并在 `/api/health` 就绪后仅向 stdout 输出单个可立即访问的直达 URL。

---

## 7. 工程规范、打包与发布架构

- **工具链与依赖策略**：Node.js `>=22.12.0`（仓库开发推荐 Node 22.13+ + pnpm 11）+ TypeScript + Vitest + Tsup + Taskfile；统一使用 Oxc（`oxfmt` / `oxlint`）和 `prek`（`pre-commit` 与 `commit-msg` 中文 Conventional Commits 及破坏性变更 footer 钩子）。第三方依赖版本集中声明于 `pnpm-workspace.yaml` 默认 catalog（`catalogMode: strict`），内部包使用 `workspace:*`。
- **测试与构建约定**：各 workspace 测试集中放在 `src/__tests__/`，仓库级脚本与契约测试放在 `scripts/__tests__/`（由 `tsconfig.scripts.json` 纳入 `pnpm typecheck`）；全库检查（`pnpm check`）先按拓扑顺序构建内部包再运行测试。`Taskfile.yml` 通过单一 `app:build` 任务统一构建 CLI 与 Web 及其共享依赖，避免并发清理 `@fafa/i18n`。真实微信公众号集成测试隔离在 `pnpm test:integration:wechat`，不进入默认单测或 CI。
- **单包打包与自动化发布**：
  - `task cli:verify` 由 `apps/cli/scripts/package.mjs` 生成 `@elonzh/fafa` 压缩包（含 `dist/`、`themes/`、`web/`、`README.md`、`LICENSE`）并在隔离临时目录执行离线端到端验收。
  - `.github/workflows/ci.yml` 在 PR 与 `main` 推送使用单一只读 `ubuntu-24.04` 作业运行完整 `pnpm check` 与 `task cli:verify`（禁用 checkout 凭据持久化，不接触任何发布或微信凭据）。
  - `.github/workflows/docs.yml` 隔离 PR 与 `github-pages` 生产并发组，在只读 `build` 作业以 `FAFA_DOCS_BASE=/fafa/` 构建校验 Docusaurus 中英文站点，并仅在非 PR 的 `main` 运行部署至 GitHub Pages（`https://elonzh.github.io/fafa/`）。
  - `.github/workflows/release.yml` 由 `v*` 标签或从 `refs/tags/<tag>` 触发的 `workflow_dispatch` 启动：只读 `validate` 校验事件 ref、不可变提交 SHA 与根版本并运行 `pnpm check` → 只读 `cli` 按不可变提交打包验证并生成 `SHA256SUMS` → 最小权限 `publish-release` 核验摘要与草稿附件列表后公开 GitHub Release（拒绝覆盖已公开版本）→ `publish-npm` 通过 npm OIDC Trusted Publishing（`id-token: write`，`--provenance --access public`，无静态 `NPM_TOKEN`）校验 `dist.integrity` 并发布；若 GitHub Release 已公开而 npm 此前失败，从对应标签重跑工作流即可直接下载已公开 Release 的原 tarball 与 `SHA256SUMS` 校验恢复发布。
