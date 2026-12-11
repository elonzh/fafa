# FaFa 开发约定

本文件适用于整个仓库。实现、评审和提交改动时，必须同时遵守本文件与用户当前任务中的要求。

## 产品边界

- Markdown front matter、正文、共享片段和本地素材是内容权威来源；不得以平台 HTML 反向覆盖源内容。
- FaFa 的远端终点只能是微信公众号草稿箱。仓库不得增加正式发布接口、`publish` 命令或绕过人工审核的入口。
- 真实草稿写入前必须先完成无副作用预检，并在共享应用层校验用户已明确确认且构建哈希、目标真实 `appId` 与动作未变化后才允许执行上传与草稿写入；禁止绕过预检确认门禁。
- 本地 Web 工作台的多内容库列表保存在用户配置目录（`<FaFaHome>/libraries.json`），不得污染任何项目 Git 仓库；每个内容库拥有独立的运行时、缓存与文件监听器，所有内容库级 API 与前端路由必须严格按 `libraryId` 隔离，禁止跨项目串库（账号、库注册表、浏览器运行时与健康接口属于用户级共享资源）。
- 预览专用的宽度限制、交互、脚本和源码定位标记不得写入 front matter、项目配置或最终微信公众号 HTML。
- 预览日间/夜间显示模式只能作为当前预览视图状态；预览可将当前状态作为一次性导出显示模式传给共享导出层，但不得写入内容、配置或微信公众号 HTML。夜间诊断与夜间导出只改变外层阅读环境，不得强制覆盖文章主题颜色或反色图片、Mermaid 和 LaTeX 静态图片。
- HTML、PDF 和 PNG 导出必须复用共享应用层构建结果；导出文档不得包含工作台界面、同步脚本、设备外壳或源码定位标记，一次性显示模式、格式、纸张和图片宽度不得写入内容或项目配置。
- CLI 与本地 Web 工作台的默认导出文件名必须复用共享规则，保留规范化后的 Unicode 文章 ID，并统一替换跨平台非法字符、规避 Windows 保留名与处理空文件名；入口不得各自维护文件名清理逻辑。

## 架构与实现

- FaFa 收敛为单一软件发行包 `@elonzh/fafa`（CLI + 内置本机常驻 Web 工作台）及配套 Agent Skills；不得重新引入 Electron、桌面应用、VS Code 扩展或 Orca 插件。CLI、本地 Web 工作台和 Agent Skills 必须复用 `packages/application` 及其下层领域能力，不得复制渲染、校验、素材或草稿规则。
- 本地 Web 服务必须严格仅监听 `127.0.0.1`（默认高端口 `47890`，支持 `--port` 覆盖），禁止输出跨站 CORS 头，校验 `Host` 与请求 `Origin`/`Sec-Fetch-Site`（及写请求自定义头）防 DNS Rebinding 与跨站 CSRF，本机任意浏览器直连 `http://127.0.0.1:47890` 免额外解锁授权；任何读取接口不得返回账号 `appSecret` 明文。
- 本地 Web 工作台现阶段不重造 Markdown 正文编辑器，重点保证基于 `fs.watch` 与 `.gitignore` 过滤的文件监听和 SSE 预览实时同步，使外部编辑器或 AI Agent 保存内容后预览自动热刷新并保持滚动位置。
- 图片图注策略必须在共享渲染层实现，项目默认值写入 `defaults.imageCaption`，单篇覆盖写入文章 `imageCaption` front matter；入口不得自行拼接图注 HTML。
- 内置文章主题 CSS 以 `packages/renderer-wechat/themes` 为唯一权威来源，并由共享渲染层注册；新增主题必须覆盖共享渲染和入口选择测试，并在 `task cli:verify` 中显式检查对应 CSS 已打包。
- 新建、修改或评审文章主题必须使用仓库的 `creating-fafa-themes` Skill 工作流，并实际检查标准样稿和可用真实文章的日间/夜间、390px/760px 最终 PNG。修改 `base.css` 时必须重新渲染并查看全部内置主题的四象限截图。夜间截图只把外层画布与控件切换为深色，带内边距的内容容器保持浅色，不得覆盖文章颜色或反色静态图片；CSS 校验、单元测试、HTML 输出或文件尺寸不能替代视觉验收，浏览器不可用时必须把视觉验证标记为未完成。
- 代码高亮必须在共享渲染层使用 Shiki 构建，所选主题写入项目默认值或文章 `codeTheme` front matter；不得由各入口分别高亮。
- 共享 Shiki 高亮器必须使用 Oniguruma/WASM 正则引擎，不得改用依赖 ES2024 `RegExp v` 标志的 JavaScript 引擎。
- 软件界面默认使用简体中文（`zh-CN`），并完整支持英文（`en`）。语言规范化与插值复用 `packages/i18n`；各入口的翻译资源由对应入口维护。协议命令、状态、配置键、主题 ID 和 front matter 字段不得翻译，界面语言不得写入项目配置或文章 front matter。
- Mermaid 围栏代码必须在构建阶段转换为静态图片并进入现有素材哈希与上传流程；SVG 栅格化前必须把 CSS 变量与 `color-mix()` 实体化为静态颜色，最终微信公众号 HTML 不得依赖 Mermaid 运行时脚本或内嵌 SVG。
- 行内与块级 LaTeX 公式必须在共享渲染层使用受限 MathJax 组件转换为静态 PNG，并进入现有素材哈希与上传流程；不得加载运行时扩展、外部链接或在最终微信公众号 HTML 中保留 MathJax 脚本、字体、LaTeX 源码和内嵌 SVG。
- 微信公众号正文小程序嵌入（文字链、图片跳转与卡片）必须使用声明式 Markdown 语法（`miniprogram://` 链接与 `miniprogram` YAML 围栏块），可选在 `fafa.config.yaml` 的 `miniprograms` 注册项目级别名，不得为了嵌入小程序放开原始 HTML；卡片封面图必须进入正文图片哈希与 `/cgi-bin/media/uploadimg` 管线，本地预览与离线导出渲染为静态占位卡片/标记，最终草稿投递输出微信专用 `<mp-common-miniprogram>` 与 `data-miniprogram-*` 标签且参与 `buildHash` 计算。
- 微信公众号正文图片（包括普通配图、Mermaid、LaTeX 与小程序卡片封面图）必须使用 `/cgi-bin/media/uploadimg`，只缓存返回 URL；只有草稿封面可使用永久素材接口并缓存 `media_id`。不得为了统一接口而把正文图片写入公众号永久素材库。
- 内容目录由共享配置层的 `contentDirs` 定义；字段缺失时默认使用 `fafa.config.yaml` 所在目录。所有内容目录递归发现 Markdown，并统一遵循根目录 `.gitignore` 过滤自动发现；显式文章和素材路径不受忽略规则阻止。各入口不得自行实现目录边界或忽略规则。
- 项目状态只写入 `.fafa/`；该目录是运行时数据，必须保持在 Git 忽略范围内。
- 主题文件和文章素材必须位于项目目录内；继续保留路径越界、危险 URL、原始 HTML 和不兼容微信 CSS 的校验。
- 第三方依赖版本统一声明在 `pnpm-workspace.yaml` 的 catalog 中；各 workspace 包使用 `catalog:`，内部包使用 `workspace:*`。
- PDF 与 PNG 导出只依赖 `playwright-core`，不得捆绑 Chromium。浏览器运行时依次使用显式路径、与当前 Playwright 版本和平台匹配的 FaFa 受管理运行时、Playwright 官方 `chrome`/`msedge` channel；所有 Chromium 启动和 channel 探测必须显式启用 `chromiumSandbox: true`。下载只能由用户明确触发，安装子进程可设置独立 `PLAYWRIGHT_BROWSERS_PATH`，父进程不得修改该全局环境变量。
- 导出遇到浏览器缺失错误并进入安装恢复流程后，恢复成功必须返回明确的重试状态，不得继续报告旧的缺失错误；恢复动作自身失败时必须传播真实失败。
- `apps/docs` 是唯一公开文档源并且必须完全使用 Docusaurus 构建；不得重新引入 VitePress、并行维护第二套站点配置或把内部工程文档纳入站点内容。文档 workspace 不得声明 `type: module`，否则 Docusaurus 生成的 CommonJS registry 无法完成服务端构建。`docs/architecture.md` 是仓库唯一的架构文档，始终维护当前生效的架构边界、模块职责与高层设计（不再使用 `docs/superpowers`、`docs/adr`、`docs/discovery` 或流水账记录），且不得被站点构建自动发布。面向用户的功能或配置变化必须同步更新中英文公开文档。
- 文档站容器镜像必须使用多阶段构建，运行阶段只包含 Docusaurus 静态输出和 Nginx 配置，并以非 root 用户监听 `8080`；镜像必须声明 `/healthz` 健康检查，Podman 构建必须使用能保留该检查的 Docker 镜像格式，交付前实际构建、运行并验证中英文页面与无扩展名路由。
- `https://github.com/elonzh/fafa` 是公开的权威代码托管地址，`.github/workflows/` 是唯一远端流水线配置；不得保留 CNB 专属配置（`.cnb.yml`、`Dockerfile.cnb`）或双平台镜像流水线。GitHub Actions 固定 Node.js 22 与 pnpm 11。
- GitHub CI（`.github/workflows/ci.yml`）必须在 Pull Request 与 `main` 推送使用单一 `ubuntu-24.04` 作业安装冻结锁文件依赖并依次运行完整 `pnpm check` 与 `task cli:verify` 验证 `@elonzh/fafa` npm 压缩包；不得读取发布、Marketplace、npm 或微信凭据，也不得运行真实微信集成测试。
- GitHub 文档工作流（`.github/workflows/docs.yml`）使用 `FAFA_DOCS_BASE=/fafa/` 构建并验证 Docusaurus 静态站点，非 PR 运行自动部署至 GitHub Pages（`https://elonzh.github.io/fafa/`）。
- CLI 正式 npm 包名为 `@elonzh/fafa`，由 `apps/cli/scripts/package.mjs` 将内部 `@fafa/*` 打包为 ESM、从 `pnpm-workspace.yaml` catalog 自动解析第三方运行时依赖，并镜像内置主题与 Web 工作台静态产物生成压缩包；修改 CLI 打包、Web 构建集成或运行时依赖解析后运行 `task cli:verify`。
- 项目不自动修改版本、维护 `CHANGELOG.md` 或引入 Release Please。维护者推送严格等于根版本的 `v<version>` 标签（或从该标签 ref 手动触发）后，GitHub Release 工作流（`.github/workflows/release.yml`）在只读作业中校验标签与不可变提交 SHA 一致并完成质量门禁与 `@elonzh/fafa` 压缩包验证及 `SHA256SUMS` 生成，再由最小权限作业公开草稿 Release（不得覆盖已公开 Release），最后通过 npm Trusted Publishing（OIDC，`id-token: write`，`npm publish --provenance --access public`，不配置静态 `NPM_TOKEN`）校验 `dist.integrity` 并发布 `@elonzh/fafa`（支持 GitHub 已公开后按原 tarball 校验恢复发布）。
- 修改现有文件时保留用户无关改动，不执行破坏性 Git 操作，不提交生成的 `out/`、`release/`、`.fafa/` 或缓存目录。

## 开发与验证

- 使用 Node.js 22（npm 发行下限 `>=22.12.0`）、pnpm 11 和仓库已有的 Taskfile/Oxc/Vitest/Tsup 工具链。
- 常规改动至少运行受影响包的类型检查和测试；交付前运行 `pnpm check`。
- 测试代码不得与实现文件同级混放。应用和包测试分别放在其 workspace 的 `src/__tests__/` 目录，仓库级脚本与自动化契约测试放在 `scripts/__tests__/` 目录；TypeScript 与 Vitest 配置必须覆盖这些目录。
- 全新 checkout 中不得依赖本地残留的 `dist/` 或 `out/`；全库测试和 CLI 打包必须先按 workspace 依赖顺序构建内部包。
- 跨平台 URL 与文件路径解析、拼接和转换必须使用标准库（`node:path`、`node:url`、`URL` / `URLSearchParams`、`pathToFileURL`），禁止手工正则拆解或字符串拼接替换；不得把文件系统绝对路径直接交给 ESM 加载器。
- 安装 Git 钩子使用 `prek install`，全库手动检查使用 `prek run --all-files`。
- 测试不得访问真实公众号，除非用户明确要求运行已隔离的远端集成测试并提供所需环境。

## 提交规范

- 所有人工提交遵循 Conventional Commits：

  ```text
  <type>(<scope>): <中文说明>
  ```

- `type` 使用 `feat`、`fix`、`docs`、`refactor`、`test`、`build`、`ci`、`chore`、`perf`、`style` 或 `revert`；`scope` 可省略。
- 标题必须包含明确的中文说明，避免“更新代码”“修复问题”等无法表达范围的描述。
- 后续开发默认在每个完整、已验证且可独立回退的功能点结束后自动创建提交，无需用户重复提醒；多个功能点必须按合理边界拆成独立提交，用户明确要求暂不提交时除外。
- 除非用户明确要求创建或切换分支，否则后续开发默认在当前分支工作；不得仅因开始新功能就主动创建分支。
- 每个功能提交应同时包含与该功能直接相关的实现、测试、文档和长期规则；不得把无关改动或生成物顺带提交。
- 标题后空一行，并提供清晰完整的中文正文。正文至少包含：

  ```text
  变更：
  - 说明为什么修改以及主要实现。

  验证：
  - 列出实际执行的检查命令和结果。
  ```

- 破坏性变更使用 `!`，并在 footer 中写明 `BREAKING CHANGE:`。
- 提交前运行 prek；不得使用 `--no-verify` 绕过仓库钩子。

## 维护本文件

- 后续开发中出现新的重要产品边界、架构决策、安全限制、验证流程或提交规则时，必须在同一批改动中更新 `AGENTS.md`。
- 只记录可长期复用的规则，不记录临时路径、一次性故障、个人凭据、具体提交哈希或短期实现状态。
