# 文档站点与自动发布流水线设计

## 目标

FaFa 需要一个可公开访问、可本地预览、与产品能力同步的文档站点，以及覆盖持续集成、文档部署、版本管理、跨平台发行物、GitHub Release 和可选 VS Code Marketplace 投递的自动化流水线。

完成后的仓库应满足：

- 开发者可以在本地构建和检查文档站点。
- Pull Request 和 `main` 分支改动会经过统一质量门禁与真实打包验证。
- `main` 更新后自动部署文档站点。
- Conventional Commits 自动汇总为 Release PR；合并 Release PR 后自动产生版本、变更日志、标签和经过验证的发行物。
- GitHub Release 在全部必需发行物成功前保持草稿，失败可以安全重试，不发布不完整版本。
- 自动化只发布 FaFa 软件和文档，不改变“微信公众号只投递草稿、不正式发布文章”的产品边界。

## 技术选择

### 文档框架

使用 VitePress，在 pnpm workspace 中新增 `apps/docs`：

- VitePress 直接消费 Markdown，适合把 README 中已经稳定的说明拆成可导航文档。
- 默认主题提供响应式布局、多语言导航、本地全文搜索、代码块和 Markdown 扩展，不需要维护一套自定义站点运行时。
- 构建产物是静态文件，可以由 GitHub Pages 官方 Actions 发布。
- 站点构建纳入现有 Node.js 22、pnpm 11、TypeScript 和 Oxc 工具链。

不选 Astro Starlight：它的内容集合与组件能力更丰富，但 FaFa 当前不需要博客、复杂内容组件或额外框架边界。不选自建 React/Vite 站点：它会让团队自行维护路由、搜索、可访问性和 Markdown 渲染，偏离文档交付目标。

### 版本与 Release

使用 Release Please 的 manifest 模式和 `node` release type：

- 按仓库现有 Conventional Commits 计算 SemVer。
- 持续维护一个 Release PR，在其中更新统一产品版本与 `CHANGELOG.md`。
- Release PR 合并后创建带标签的草稿 GitHub Release。
- 发行流水线使用 Release Please 输出的版本和标签构建、验证、上传发行物，最后才把 Release 转为公开状态。

不采用“每次合并 `main` 立即发版”：普通功能合并仍需持续集成，但版本发布应保留合并 Release PR 这一明确确认点。不采用手工标签：它无法自动维护版本文件、变更日志和发布说明，也容易让源代码版本与发行物版本漂移。

## 文档站点架构

### 目录与边界

站点位于 `apps/docs`，作为私有 workspace 包参与 `pnpm -r build`。现有仓库 `docs/adr`、`docs/discovery`、`docs/implementation` 和 `docs/superpowers` 继续作为内部设计与实施记录，不被 VitePress 自动发布。

公开内容采用以下结构：

```text
apps/docs/
├── .vitepress/
│   ├── config.ts
│   └── theme/
│       ├── index.ts
│       └── custom.css
├── public/
│   └── fafa.svg
├── guide/
│   ├── getting-started.md
│   ├── installation.md
│   ├── content-library.md
│   ├── markdown.md
│   ├── obsidian.md
│   ├── desktop.md
│   └── vscode.md
├── reference/
│   ├── configuration.md
│   ├── frontmatter.md
│   ├── cli.md
│   ├── themes.md
│   └── troubleshooting.md
├── maintainers/
│   └── releasing.md
├── en/
│   ├── guide/
│   ├── reference/
│   ├── maintainers/
│   └── index.md
└── index.md
```

中文是根语言，英文使用 `/en/`。两套导航、侧边栏、搜索文案和核心内容保持同样的信息架构。语言只影响文档展示，不翻译 CLI 命令、配置键、front matter 字段、主题 ID、错误码和工作流名称。

### 信息架构

首页先说明 FaFa 的用途和安全边界，再提供三个直接入口：安装 FaFa、在 VS Code 中使用、创建第一篇公众号草稿。正文文档覆盖：

- 安装桌面应用、内置 CLI 和 VSIX。
- `fafa.config.yaml`、多内容目录、`.gitignore` 和本地状态目录。
- Markdown/GFM、Obsidian 嵌入、图片、Shiki、LaTeX、Mermaid 和图片图注。
- 项目默认值与文章 front matter。
- CLI、桌面端和 VS Code 的完整工作流。
- 微信账号、无副作用预检、显式确认和仅草稿边界。
- 常见配置、素材、权限、IP 白名单和打包问题。
- 维护者发布流程、Secrets、失败恢复和发行物清单。

README 保留仓库总览、开发入口和指向文档站点的链接，不再承担完整用户手册。站点内容以当前实现和测试为准，不承诺尚未实现的平台正式发布、自动更新或小程序卡片能力。

### 构建与展示

VitePress 配置提供：

- 本地全文搜索及中英文搜索界面。
- GitHub 仓库、最新 Release 和下载入口。
- `cleanUrls`、sitemap、编辑链接和最后更新时间。
- 本地开发默认 `base: "/"`；GitHub Pages 构建从 `FAFA_DOCS_BASE` 接收 `/fafa/`，避免本地预览依赖仓库子路径。
- 使用现有 FaFa 图标和自定义 CSS，保持轻量、编辑型、蓝绿色强调的视觉风格；不引入营销卡片堆叠或模拟设备外壳。
- 自动生成的 `.vitepress/dist` 和缓存目录保持 Git 忽略。

## 持续集成

### `ci.yml`

触发条件为指向 `main` 的 Pull Request、推送到 `main` 以及手动运行。默认权限只有 `contents: read`，并使用并发组取消同一分支的过期运行。

作业分为：

1. `quality` 在 Ubuntu 24.04 执行冻结锁文件安装和 `pnpm check`，覆盖 catalog、格式、lint、类型检查、单元测试及所有 workspace 构建。
2. `desktop-package` 在 macOS 15 ARM64 执行 `task desktop:verify`，验证 `FaFa.app`、内置 CLI、双语资源、Shiki、MathJax、Mermaid 和原生 Sharp。
3. `vscode-package` 使用 macOS 15 ARM64、macOS 15 Intel、Ubuntu 24.04 和 Windows 2025 矩阵执行 `task vscode:verify`，证明每个平台 VSIX 都包含正确原生依赖并可实际转换图片。

CI 永远不读取微信公众号凭据，也不运行 `test:integration:wechat`。真实微信集成继续只能由维护者在隔离账号和明确环境变量下手动执行。

### 依赖安装

所有作业使用 Node.js 22 和 pnpm 11，按以下顺序准备环境：

1. `actions/checkout`。
2. `pnpm/action-setup` 安装 pnpm 11。
3. `actions/setup-node` 安装 Node.js 22 并缓存 pnpm store。
4. `pnpm install --frozen-lockfile --config.confirm-modules-purge=false`。

仓库继续只从 `pnpm-workspace.yaml` catalog 声明第三方依赖版本。

## 文档自动部署

`docs.yml` 在 Pull Request 上只构建，在 `main` 推送和手动运行时构建并部署：

1. 以冻结锁文件安装依赖。
2. 设置 `FAFA_DOCS_BASE=/fafa/` 并运行 `task docs:verify`。
3. 使用 `actions/configure-pages` 和 `actions/upload-pages-artifact` 上传静态站点。
4. 仅在 `main` 或手动部署时，由具有 `pages: write` 与 `id-token: write` 的独立 `deploy` 作业发布到 `github-pages` environment。

部署作业使用固定并发组，新的 `main` 部署不会被旧运行覆盖。仓库首次接入时通过 GitHub API 把 Pages 构建类型设为 `workflow`；自定义域名不属于首版范围。

当前仓库是私有仓库。GitHub Pages 对私有仓库的可用性由账号套餐决定，而 Pages 站点本身按 GitHub 规则公开访问；如果 API 拒绝启用，代码与 Actions 仍保持完整，外部套餐升级是唯一剩余环境前置条件。

## 统一版本

根 `package.json`、所有 `apps/*/package.json` 和 `packages/*/package.json` 使用同一产品版本。CLI 不再硬编码版本字符串，而是从自己的构建清单得到版本；桌面与 VSIX 验证脚本也从对应 manifest 读取预期值。

新增版本一致性检查，至少验证：

- 所有 workspace manifest 版本等于根版本。
- CLI `--version` 等于 manifest 版本。
- Electron 产物名和 VSIX 产物名包含该版本。
- Release Please manifest 当前版本等于根版本。

Release Please `extra-files` 更新全部 workspace manifest。版本一致性检查进入 `pnpm check`，因此 Release PR 中漏掉任何版本文件都会失败。

## GitHub Release 流程

### Release Please 阶段

`release.yml` 在 `main` 推送和手动运行时执行 Release Please。工作流使用最小 `contents: write`、`pull-requests: write` 与 `issues: write` 权限。

配置 `RELEASE_PLEASE_TOKEN` 时使用细粒度 PAT，使 Release Please 创建的 PR 能触发普通 PR CI；未配置时可回退仓库 `GITHUB_TOKEN`，但维护者文档会明确说明 bot PR 不触发其它工作流这一 GitHub 限制。

Release 配置采用：

- `release-type: node`
- 单一根组件与 `v<version>` 标签
- `draft: true`
- pre-1.0 阶段保留正常 SemVer：`feat` 增加 minor，`fix` 增加 patch，`!` 增加 major
- 中文 Conventional Commit 内容按默认分类生成 `CHANGELOG.md` 和 Release notes

### 发行物矩阵

Release Please 创建草稿 Release 后，流水线构建：

| 平台        | 桌面发行物                      | VS Code 发行物                            |
| ----------- | ------------------------------- | ----------------------------------------- |
| macOS ARM64 | `FaFa-<version>-arm64.dmg`、ZIP | `fafa-vscode-<version>-darwin-arm64.vsix` |
| macOS x64   | `FaFa-<version>-x64.dmg`、ZIP   | `fafa-vscode-<version>-darwin-x64.vsix`   |
| Windows x64 | 不在当前产品范围                | `fafa-vscode-<version>-win32-x64.vsix`    |
| Linux x64   | 不在当前产品范围                | `fafa-vscode-<version>-linux-x64.vsix`    |

每个矩阵作业先执行对应本地验证器，再上传短期 workflow artifact。最终 `publish-release` 作业下载全部产物、拒绝缺失或重名文件、生成 `SHA256SUMS`，使用 `gh release upload --clobber` 写入正确草稿 Release，最后将 Release 从草稿转为正式并标记为 latest。

### macOS 签名与公证

正式 DMG/ZIP 必须使用 Developer ID 签名和 Apple notarytool 公证。发行作业要求以下 GitHub Secrets：

- `CSC_LINK`
- `CSC_KEY_PASSWORD`
- `APPLE_API_KEY_P8`
- `APPLE_API_KEY_ID`
- `APPLE_API_ISSUER`

工作流把 API Key 写入 `RUNNER_TEMP` 下的临时文件，并只通过环境变量把路径交给 electron-builder。构建后运行 `codesign --verify --deep --strict`、`spctl` 和 `xcrun stapler validate`。任一 Secret 缺失、签名失败或公证失败都会让 Release 保持草稿；不允许把临时签名或未公证桌面应用自动公开。

### 失败恢复

Release workflow 的 `workflow_dispatch` 接受可选 `tag`：

- 普通 `main` 推送只在 Release Please 输出 `release_created=true` 时构建。
- 手动传入标签时，流水线先确认该标签存在且对应草稿 Release，再重新构建并以 `--clobber` 上传。
- 已经公开的 Release 不允许通过恢复入口覆盖。

这使网络、runner 或签名服务临时故障可以安全重试，而不需要删除标签或手工创建第二个 Release。

### VS Code Marketplace

GitHub Release 是必需且权威的下载渠道。配置 `VSCE_PAT` 后，Release 成功发布会触发一个后续 Marketplace 作业，依次发布同版本的四个平台 VSIX。Marketplace 失败不回滚已经验证的 GitHub Release，但作业保持失败并可手动重试；未配置 `VSCE_PAT` 时清晰跳过，不影响 GitHub Release。

## 供应链与权限

- 所有工作流显式声明最小 `permissions`，发布权限只存在于需要的作业。
- Pull Request 作业不使用发布、Apple、Marketplace 或微信 Secrets。
- 自动化引用稳定的 Action 主版本，Dependabot 每周检查 npm 与 GitHub Actions 更新。
- 生成物只通过 GitHub Actions artifact 在作业间传递，不提交 `release/`、`out/`、`.fafa/` 或文档构建目录。
- Release 文件附带 SHA-256 校验和；首版不增加自动更新器、包管理器仓库或代码签名之外的新分发系统。
- 微信草稿投递能力和凭据不进入软件 Release 流程。

## 本地命令与验证

新增或统一以下任务：

```sh
task docs:dev
task docs:verify
task ci:verify
task release:verify
```

- `docs:verify` 构建 VitePress 并检查关键中英文页面、站内链接和 Pages base。
- `ci:verify` 检查工作流 YAML、触发条件、权限、runner 矩阵和冻结安装命令。
- `release:verify` 检查统一版本、Release Please 配置、发行物清单、草稿发布门槛和恢复入口。

测试先行覆盖版本漂移、错误工作流权限、缺失平台矩阵、非草稿 Release、缺失校验和以及没有手动恢复标签的情况。最终验证包括：

```sh
pnpm check
PREK_HOME=/private/tmp/fafa-prek-cache prek run --all-files
task docs:verify
task desktop:verify
task vscode:verify
task ci:verify
task release:verify
```

实现推送后还需检查 GitHub Actions 真实运行结果、Pages 部署 URL、Release Please PR 和草稿 Release 行为；本地 YAML 解析成功不能替代远端验证。

## 文档与长期规则

README 增加正式文档、CI 状态、最新 Release 和下载链接，并把重复的详细用法迁移为站点入口。维护者发布文档列出 Secrets 的创建方式、Release PR 合并步骤、失败恢复和 Marketplace 可选配置。

`AGENTS.md` 在同一批改动中增加长期规则：

- 公开文档只来自 `apps/docs`，内部决策与计划不会被自动发布。
- Release Please 是唯一版本与 GitHub Release 入口，不手工修改标签或绕过草稿门禁。
- 所有 workspace 与 CLI 版本必须同步。
- macOS 正式发行必须签名、公证并验证；临时签名只能用于本地开发包。
- CI 和发布工作流必须最小授权，禁止注入微信凭据或运行真实草稿集成测试。

## 非目标

- 不增加微信公众号正式发布功能。
- 不实现 Electron 自动更新客户端。
- 不发布 npm workspace 包。
- 不构建 Windows/Linux 桌面应用。
- 不接入 Open VSX、自托管下载站或额外 CDN。
- 不自动公开内部 ADR、问卷、实施计划或敏感运营资料。
- 不在首版配置自定义域名。
