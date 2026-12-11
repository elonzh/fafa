# 发发 FaFa 架构设计

发发（FaFa）是一个本地优先的微信公众号 Markdown 排版、预览、导出与草稿投递工具箱。仓库采用 **pnpm Monorepo（`apps/` + `packages/`）**，对外交付单一 npm 包 **`@elonzh/fafa`**（同时包含 CLI 与内置本机常驻 Web 工作台），并配套编排 CLI 与主题验收的 **Agent Skills**。

本文档是仓库**唯一的架构文档**，维护当前生效的架构边界、模块职责、核心管线与工程契约。面向用户的使用说明与参考手册位于独立公开文档站（`apps/docs`）。

---

## 1. 架构原则与产品边界

- **本地内容为唯一权威来源**：Markdown front matter、正文、Obsidian 共享片段与本地素材始终留在用户内容库目录中，绝不以平台 HTML 反向覆盖源文稿。文章元信息必须与公众号账号无关（禁止写入 `account`、`accountId` 或 `accounts`）。
- **远端终点仅限草稿箱**：不存在 `publish` 命令或正式发布接口；真实草稿写入前必须先执行无副作用预检（`draft push --dry-run` / `POST /draft/plan`），并在构建哈希未变化且取得用户明确确认后才写入草稿箱。最终发布始终在微信公众号后台人工完成。
- **单一发行包与共享应用核心**：所有入口（CLI、本地 Web 工作台、Agent Skills）复用 `packages/application` 及其下层领域能力，不得各自复制渲染、校验、素材处理、导出或草稿逻辑；不维护 Electron、桌面应用、VS Code 扩展或 Orca 插件。
- **构建期全内联与零运行时依赖**：CSS 主题（级联与自定义属性解析）、Shiki 代码高亮（Oniguruma/WASM 引擎）、Mermaid 静态 PNG 栅格化（先实体化 CSS 变量与 `color-mix()`）、受限 MathJax 行内/块级 LaTeX 转静态 PNG 与图片图注全部在离线构建阶段完成；最终微信公众号 HTML 不含脚本、外部样式、内嵌 SVG 或临时 class。
- **微信素材接口分离**：正文图片（含普通配图、Mermaid 与 LaTeX 静态图）使用 `/cgi-bin/media/uploadimg`，仅缓存返回 URL，不污染永久素材库；只有草稿封面使用永久素材接口并缓存 `media_id`。
- **多内容库隔离与本地状态分离**：内容库登记表保存在用户目录 `<FAFA_HOME>/libraries.json`，账号凭据（含 `appSecret`）以 `0600` 权限原子写入 `<FAFA_HOME>/config.json`（所有读接口剥离明文密钥）；单库预览、草稿回执、素材缓存与操作记录统一保存在 Git 忽略的 `<project>/.fafa/` 目录。
- **视图状态与导出边界**：预览宽度、日间/夜间外层诊断模式、界面语言及一次性导出选项（格式、外观、PNG 宽度）均不得写入 front matter、项目配置或最终微信 HTML；夜间模式只切换外层画布与界面控件，文章正文容器保持浅色且不反色任何图片、Mermaid 与 LaTeX 静态图。
- **按需受控浏览器运行时**：PDF/PNG 导出仅依赖 `playwright-core`，不捆绑也不自动下载 Chromium；严格按显式 `--browser-path` → `<FAFA_HOME>/browsers/` 版本匹配受管理运行时 → 系统 `chrome`/`msedge` stable channel 顺序解析，所有启动强制 `chromiumSandbox: true`。

---

## 2. 领域语言

| 术语           | 定义                                                                                                            |
| -------------- | --------------------------------------------------------------------------------------------------------------- |
| **内容库**     | 由 `fafa.config.yaml` 界定、包含源文稿、共享片段与素材的本地目录集合，可直接作为 Obsidian vault。               |
| **源文稿**     | 带有非空 `title` front matter、作为文章权威来源的普通 Markdown 文件。                                           |
| **共享片段**   | 通过 Obsidian `![[...]]` 语法被多篇源文稿引用、在构建期展开并参与构建哈希的 Markdown 单元。                     |
| **素材**       | 文章引用的非文本内容，分为文章本地素材、内容库共享素材与 HTTPS 远程素材（以及构建期生成的 Mermaid/LaTeX PNG）。 |
| **文章元信息** | 保存于源文稿 front matter 的账号无关描述信息（标题、作者、摘要、封面、原文链接、评论设置、单篇样式覆盖）。      |
| **渲染产物**   | 源文稿、共享片段、素材与主题共同决定的一次微信兼容 HTML 及对应确定性构建哈希。                                  |
| **平台草稿**   | 已进入目标微信公众号草稿箱但尚未正式发布的远端草稿；重复投递按本地回执原位更新同一草稿。                        |
| **本地状态**   | 存放在 `.fafa/` 中的操作记录、投递回执、构建缓存与素材映射，不属于内容本身，删除后可重建。                      |

---

## 3. 系统架构总览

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
  MARKDOWN --> ASSETS["packages/assets"]
  ASSETS --> RENDERER["packages/renderer-wechat"]
  APP --> EXPORTER["packages/exporter"]
  APP --> ADAPTER["packages/wechat-adapter"]
  ADAPTER --> CLIENT["packages/wechat-client"]
  CLIENT --> DRAFT["微信公众号草稿箱"]
```

---

## 4. 代码模块与包职责

| 目录 / 包                  | 职责边界                                                                                                                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/domain`          | 平台中立领域类型、诊断结构、稳定错误码与 `FaFaError`。                                                                                                                                                       |
| `packages/i18n`            | 界面语言规范化（`zh-CN` 默认 / `en`）、模板插值与共享本地化工具。                                                                                                                                            |
| `packages/config`          | `fafa.config.yaml` 加载与校验（含 `miniprograms` 小程序别名表）、`contentDirs` 递归发现、根 `.gitignore` 过滤、多内容库注册表（`libraries.json`）、front matter 读写、账号凭据管理与安全路径边界。           |
| `packages/markdown`        | Markdown/GFM AST 解析、Obsidian 整篇/标题/块/图片嵌入展开（含缺失、歧义与循环检测）、内部链接降级、小程序卡片/链接解析、素材发现与原始 HTML / 危险 URL 拦截。                                                |
| `packages/assets`          | 远程 HTTPS 下载保护、图片格式识别、按正文/封面用途转码压缩与内容哈希缓存。                                                                                                                                   |
| `packages/renderer-wechat` | 7 套内置 CSS 主题（唯一权威来源 `themes/`）、自定义主题校验、级联解析与变量实体化全内联、Shiki（Oniguruma/WASM）、Mermaid/MathJax 静态 PNG 转换、微信小程序双态渲染与 5:4 封面预警、图片图注策略与构建哈希。 |
| `packages/exporter`        | 复用共享构建结果的离线 HTML、PDF（A4）与 PNG 长图导出、跨平台 Unicode 默认文件名规范化与受控 Chromium 运行时探测/安装。                                                                                      |
| `packages/wechat-client`   | 项目无关的微信公众号请求客户端、Token 抽象、图文图片/永久素材与草稿箱 CRUD API（无其他内部依赖，无正式发布接口）。                                                                                           |
| `packages/wechat-adapter`  | 文件 Token 缓存、微信错误向 FaFa 稳定错误码映射与默认客户端装配。                                                                                                                                            |
| `packages/application`     | 编排离线构建、校验诊断、预览生成、幂等草稿预检/原位投递、`.fafa/` 状态持久化与操作日志。                                                                                                                     |
| `packages/web-server`      | 仅绑定 `127.0.0.1` 的 HTTP/SSE 服务端、按 `libraryId` 隔离的运行时池、`fs.watch` + `.gitignore` 文件监听、直达 URL 构造与跨平台用户级后台常驻服务管理（launchd / systemd / Task Scheduler）。                |
| `apps/web`                 | 本地多内容库 Web 工作台静态 SPA（React 19 + Tailwind CSS v4 + TanStack Router/Query + 自托管 Geist 字体 + PWA），零外部 CDN 依赖。                                                                           |
| `apps/cli`                 | 命令行入口（`fafa`）与 `@elonzh/fafa` 单包发行脚本（ESM 打包内联 `@fafa/*`、从 catalog 解析第三方运行时依赖、内嵌主题 CSS 与 `apps/web/dist`）。                                                             |
| `apps/docs`                | 唯一公开文档站（Docusaurus 中英文双语 + 本地搜索 + 非 root Nginx 容器镜像），严格排除内部工程文档。                                                                                                          |
| `skills/`                  | 配套 Agent Skills：`fafa`（日常写作、预览、导出与草稿投递）与 `creating-fafa-themes`（主题契约与日间/夜间、390px/760px 四象限视觉验收）。                                                                    |

---

## 5. 核心渲染、导出与草稿投递管线

```mermaid
flowchart LR
  A["1. 发现与解析\ncontentDirs + .gitignore\nfront matter + Obsidian 嵌入"] --> B["2. 富内容与素材管线\n图片转码压缩 · Shiki\nMermaid/LaTeX -> 静态 PNG"]
  B --> C["3. 主题内联与硬校验\nCSS 级联/变量全内联\n移除临时 class · 生成构建哈希"]
  C --> D1["本地预览 / 离线导出\nHTML · PDF(A4) · PNG 长图"]
  C --> D2["草稿预检 (dry-run)\n比对本地回执与素材缓存"]
  D2 -->|"构建哈希一致 + 明确确认"| E["草稿投递\n正文图 uploadimg · 封面永久素材\n创建或原位更新草稿"]
```

- **构建哈希防漂移**：源文稿、展开后的共享片段、本地/远程素材、主题、代码高亮与解析后的小程序嵌入配置共同决定 `buildHash`；任何依赖变更都会使旧预检失效，阻止过期投递。
- **幂等原位更新**：`.fafa/` 按账号隔离保存草稿 `media_id` 回执与素材上传缓存；重复投递同一文章时原位更新既有草稿，绝不在更新失败后静默新建重复草稿。
- **跨平台导出文件名**：CLI 与 Web 工作台复用 `packages/exporter` 共享规则，保留规范化后的 Unicode 文章 ID，替换非法字符并规避 Windows 保留名；夜间导出附加 `-night` 后缀。

---

## 6. 本地常驻 Web 工作台与安全边界

- **网络与请求安全**：服务端严格监听 `127.0.0.1`（默认端口 `47890`，支持 `--port`），不输出跨站 CORS 响应头，对所有请求校验 `Host` 白名单，对 API 校验同源 `Origin` / `Sec-Fetch-Site`，对写请求强制校验自定义防 CSRF 头；本机任意浏览器、PWA 窗口或 Orca 内嵌标签页可直接访问，免额外解锁门槛。
- **多内容库隔离与实时同步**：所有 API 与前端路由（`/libraries/<libraryId>?article=<path>&tab=style|deliver`）严格按 `libraryId` 隔离；每个内容库维护独立 `LibraryRuntime` 与基于 `.gitignore` 过滤的 `fs.watch` 监听器，外部编辑器保存后通过 SSE 推送 `article.updated` / `articles.changed` / `config.changed` 实现保滚动位置热刷新。
- **单行智能体直达链路**：`fafa ui [dir] [--article <path>] [--tab style|deliver] --print-url` 自动复用运行中的服务、唤醒已安装用户服务或拉起分离式后台进程，并在 `/api/health` 就绪后仅向 stdout 输出单个可立即访问的直达 URL。

---

## 7. 工程规范、打包与发布架构

- **工具链与依赖策略**：Node.js 22 + pnpm 11 + TypeScript + Vitest + Tsup + Taskfile；统一使用 Oxc（`oxfmt` / `oxlint`）和 `prek`（`pre-commit` 与 `commit-msg` 中文 Conventional Commits 钩子）。第三方依赖版本集中声明于 `pnpm-workspace.yaml` 默认 catalog（`catalogMode: strict`），内部包使用 `workspace:*`。
- **测试目录约定**：各 workspace 测试集中放在 `src/__tests__/`，仓库级脚本与契约测试放在 `scripts/__tests__/`；全库检查（`pnpm check`）在全新 checkout 下先按拓扑顺序构建内部包再运行测试。真实微信公众号集成测试隔离在 `pnpm test:integration:wechat`，不进入默认单测或 CI。
- **单包打包与自动化发布**：
  - `task cli:verify` 由 `apps/cli/scripts/package.mjs` 生成 `@elonzh/fafa` 压缩包（含 `dist/`、`themes/`、`web/`）并在隔离临时目录执行离线端到端验收。
  - `.github/workflows/ci.yml` 在 PR 与 `main` 推送运行完整 `pnpm check` 并在 `ubuntu-24.04`、`macos-15`、`windows-2025` 验证 `task cli:verify`（不接触任何发布或微信凭据）。
  - `.github/workflows/docs.yml` 以 `FAFA_DOCS_BASE=/fafa/` 构建并验证 Docusaurus 中英文站点并部署至 GitHub Pages。
  - `.github/workflows/release.yml` 由严格匹配根版本的 `v<version>` 标签触发：通过质量门禁与草稿 Release 门禁（拒绝覆盖已公开 Release）→ 验证单包压缩包与 `SHA256SUMS` → 公开 GitHub Release → 通过 npm OIDC Trusted Publishing（`id-token: write`，`--provenance --access public`，无静态 `NPM_TOKEN`）发布 `@elonzh/fafa`。
