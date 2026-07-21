# 文档站点与自动发布流水线实施计划

> **执行要求：** 使用 `superpowers:executing-plans` 按任务顺序实施；每个任务先写失败测试，再实现最小变更，并在独立验证通过后提交。

**目标：** 建立中英文 VitePress 文档站点，并用 GitHub Actions 完成质量门禁、GitHub Pages 部署、Release Please 版本管理、签名公证的 macOS 桌面发行物、四平台 VSIX、校验和、GitHub Release 与可选 Marketplace 发布。

**架构：** `apps/docs` 是唯一公开文档源；根目录的 Vitest 契约测试和 Node 验证器约束文档、CI 与发布配置。普通 CI、Pages 与 Release 分成三个最小权限工作流；Release Please 先创建草稿 Release，平台作业通过 workflow artifacts 汇总发行物，最终作业检查完整性后才公开 Release。

**技术栈：** Node.js 22、pnpm 11、VitePress 1.6、Vue 3.5、TypeScript、Vitest、YAML、Task、GitHub Actions、Release Please、electron-builder、VSCE。

---

## 任务一：建立文档站点契约与基础骨架

**文件：**

- 新建：`scripts/documentation.test.ts`
- 新建：`apps/docs/package.json`
- 新建：`apps/docs/tsconfig.json`
- 新建：`apps/docs/.vitepress/config.ts`
- 新建：`apps/docs/.vitepress/theme/index.ts`
- 新建：`apps/docs/.vitepress/theme/custom.css`
- 新建：`apps/docs/public/fafa.svg`
- 新建：`apps/docs/index.md`
- 新建：`apps/docs/en/index.md`
- 修改：`pnpm-workspace.yaml`
- 修改：`.gitignore`
- 修改：`Taskfile.yml`
- 修改：`pnpm-lock.yaml`

### 第一步：编写失败的文档契约测试

在 `scripts/documentation.test.ts` 中读取站点清单和配置，断言：

- `apps/docs` 是私有 workspace，提供 `dev`、`build`、`preview`、`typecheck` 和 `verify`。
- VitePress 同时配置根中文与 `/en/` 英文 locale、本地搜索、`cleanUrls`、sitemap、编辑链接和最后更新时间。
- `base` 默认是 `/`，并可由 `FAFA_DOCS_BASE` 覆盖。
- 首页、主题、图标和中英文入口存在。
- 内部 `docs/adr`、`docs/discovery`、`docs/implementation`、`docs/superpowers` 不在公开站点源码下。

运行：

```sh
pnpm vitest run scripts/documentation.test.ts
```

预期：因 `apps/docs` 尚不存在而失败。

### 第二步：实现最小 VitePress 站点

- 在 catalog 中固定 `vitepress: 1.6.4` 和 `vue: 3.5.40`，文档包使用 `catalog:`。
- 配置中文默认语言和英文 `/en/`，两套导航、侧边栏与本地搜索文案。
- 从 `FAFA_DOCS_BASE` 读取并规范化 base；站点地址设为 `https://elonzh.github.io/fafa/`。
- 复用 FaFa SVG，并用轻量蓝绿色主题实现可访问的桌面与移动布局。
- 忽略 `.vitepress/dist` 与 `.vitepress/cache`。
- Taskfile 增加 `docs:dev` 与 `docs:verify`。

安装并验证：

```sh
CI=true pnpm install --no-frozen-lockfile --config.confirm-modules-purge=false
pnpm vitest run scripts/documentation.test.ts
pnpm --filter @fafa/docs typecheck
pnpm --filter @fafa/docs build
```

预期：全部通过。

### 第三步：提交文档骨架

```sh
PREK_HOME=/private/tmp/fafa-prek-cache prek run --all-files
git add .gitignore Taskfile.yml pnpm-workspace.yaml pnpm-lock.yaml scripts/documentation.test.ts apps/docs
git commit -m "feat(docs): 建立中英文文档站点基础" -m "变更：
- 新增 VitePress 双语站点、响应式主题、本地搜索与 Pages base 配置。
- 将文档构建纳入 workspace、Taskfile 和契约测试。

验证：
- pnpm vitest run scripts/documentation.test.ts
- pnpm --filter @fafa/docs typecheck
- pnpm --filter @fafa/docs build
- PREK_HOME=/private/tmp/fafa-prek-cache prek run --all-files"
```

## 任务二：补齐公开用户文档与站点验证器

**文件：**

- 修改：`scripts/documentation.test.ts`
- 新建：`apps/docs/scripts/verify.mjs`
- 新建：`apps/docs/guide/*.md`
- 新建：`apps/docs/reference/*.md`
- 新建：`apps/docs/maintainers/releasing.md`
- 新建：`apps/docs/en/guide/*.md`
- 新建：`apps/docs/en/reference/*.md`
- 新建：`apps/docs/en/maintainers/releasing.md`
- 修改：`apps/docs/index.md`
- 修改：`apps/docs/en/index.md`
- 修改：`README.md`
- 修改：`AGENTS.md`

### 第一步：扩展失败的内容契约测试

先断言设计文档中的全部中英文页面存在，并检查关键边界：

- Markdown、GFM、Obsidian、Shiki、Mermaid、LaTeX、图注和 front matter 均有说明。
- `contentDirs` 缺失时以配置目录为默认值，显式目录允许处理 `.gitignore` 命中的文件。
- 微信只支持无副作用预检与显式确认后的草稿投递，不出现正式发布承诺。
- 维护者文档列出发行物、Secrets、失败恢复与 Marketplace 可选发布。

运行测试并确认缺页失败。

### 第二步：编写中英文文档与构建验证器

- 中文与英文保持相同信息架构；协议命令、配置键、front matter 字段和主题 ID 不翻译。
- 用当前实现、示例项目和测试作为事实来源，不承诺自动更新、小程序卡片或微信公众号正式发布。
- `verify.mjs` 先构建站点，再检查关键 HTML、静态资源、双语入口和指定 base；任何缺页、错误绝对路径或内部设计文档泄漏都失败。
- README 保留仓库总览、安装开发命令、状态徽章和文档/Release 入口，将详细使用说明指向站点。
- AGENTS 增加“`apps/docs` 是唯一公开文档源、功能变更同步中英文文档、内部计划不发布”的长期规则。

验证：

```sh
pnpm vitest run scripts/documentation.test.ts
FAFA_DOCS_BASE=/fafa/ task docs:verify
```

### 第三步：提交完整站点内容

```sh
PREK_HOME=/private/tmp/fafa-prek-cache prek run --all-files
git add README.md AGENTS.md scripts/documentation.test.ts apps/docs Taskfile.yml
git commit -m "docs(site): 完善中英文用户与维护者手册" -m "变更：
- 补齐安装、内容管理、Markdown、入口、配置、front matter、主题、故障排查和发布手册。
- 增加构建产物、双语入口、Pages base 与公开内容边界验证。

验证：
- pnpm vitest run scripts/documentation.test.ts
- FAFA_DOCS_BASE=/fafa/ task docs:verify
- PREK_HOME=/private/tmp/fafa-prek-cache prek run --all-files"
```

## 任务三：建立质量门禁、Pages 部署与依赖更新

**文件：**

- 新建：`scripts/automation.test.ts`
- 新建：`scripts/verify-automation.mjs`
- 新建：`.github/workflows/ci.yml`
- 新建：`.github/workflows/docs.yml`
- 新建：`.github/dependabot.yml`
- 修改：`package.json`
- 修改：`Taskfile.yml`
- 修改：`README.md`
- 修改：`AGENTS.md`
- 修改：`pnpm-lock.yaml`

### 第一步：编写失败的自动化契约测试

使用 `yaml` 解析工作流并断言：

- CI 只在 PR、`main` 推送和手动触发，默认只有 `contents: read`。
- `quality` 使用 `ubuntu-24.04`，桌面验证使用 `macos-15`，VSIX 矩阵完整包含 `macos-15`、`macos-15-intel`、`ubuntu-24.04`、`windows-2025`。
- 所有作业使用 Node 22、pnpm 11、冻结锁文件和 `confirm-modules-purge=false`。
- CI 不引用微信 Secrets，也不执行 `test:integration:wechat`。
- docs 工作流在 PR 只构建，在 `main` 或手动触发时用 Pages 官方 Actions 部署，部署作业只有 `pages: write` 和 `id-token: write`。
- Dependabot 每周检查 npm 与 GitHub Actions。

运行测试并确认缺少工作流而失败。

### 第二步：实现工作流与本地验证器

- 创建取消同分支过期运行的 CI 并发组。
- Pages 构建统一执行 `FAFA_DOCS_BASE=/fafa/ task docs:verify`，上传 `apps/docs/.vitepress/dist`。
- 创建 `verify-automation.mjs`，复用契约规则并输出可读错误；Taskfile 增加 `ci:verify`。
- README 添加 CI、文档和 Release 徽章。
- AGENTS 增加自动化最小权限、固定环境、禁止微信凭据进入 CI 的长期规则。

验证：

```sh
pnpm vitest run scripts/automation.test.ts
task ci:verify
```

### 第三步：提交 CI 与 Pages

```sh
PREK_HOME=/private/tmp/fafa-prek-cache prek run --all-files
git add .github package.json pnpm-lock.yaml Taskfile.yml README.md AGENTS.md scripts/automation.test.ts scripts/verify-automation.mjs
git commit -m "ci: 建立质量门禁与文档自动部署" -m "变更：
- 增加跨平台质量与打包验证、GitHub Pages 部署和 Dependabot 更新配置。
- 用本地契约测试约束触发器、权限、runner、冻结安装及微信安全边界。

验证：
- pnpm vitest run scripts/automation.test.ts
- task ci:verify
- PREK_HOME=/private/tmp/fafa-prek-cache prek run --all-files"
```

## 任务四：统一版本并实现安全的 GitHub Release

**文件：**

- 修改：`scripts/automation.test.ts`
- 修改：`scripts/verify-automation.mjs`
- 新建：`scripts/verify-release.mjs`
- 新建：`scripts/verify-release-assets.mjs`
- 新建：`release-please-config.json`
- 新建：`.release-please-manifest.json`
- 新建：`.github/workflows/release.yml`
- 修改：`apps/cli/src/index.ts`
- 修改：`apps/cli/src/index.test.ts`
- 修改：`apps/desktop/package.json`
- 修改：`apps/desktop/electron-builder.yml`
- 修改：`apps/desktop/scripts/verify-package.mjs`
- 修改：`package.json`
- 修改：`Taskfile.yml`
- 修改：`apps/docs/maintainers/releasing.md`
- 修改：`apps/docs/en/maintainers/releasing.md`
- 修改：`AGENTS.md`

### 第一步：编写失败的版本与 Release 契约

新增断言：

- 根目录和全部 workspace manifest 版本一致，Release Please manifest 与根版本一致。
- CLI `--version` 从 manifest 读取，桌面与 VSIX 校验器也不硬编码版本。
- Release Please 采用单根组件、`node` 类型、`v` 标签、草稿 Release，并更新全部 workspace manifest。
- Release 工作流支持 `workflow_dispatch.tag` 恢复，只接受存在且仍为草稿的 Release。
- macOS ARM64/x64 产出 DMG 和 ZIP，VSIX 产出四个平台文件，最终清单无缺失或重名并生成 `SHA256SUMS`。
- macOS 发行必须存在全部签名、公证 Secrets，并实际执行 `codesign`、`spctl` 与 `stapler` 验证；任何失败都不能公开 Release。
- GitHub Release 成功后才可选执行 Marketplace 发布，缺少 `VSCE_PAT` 时明确跳过。

运行测试并确认因缺少配置及硬编码版本而失败。

### 第二步：实现统一版本与发行配置

- CLI 导入自身 `package.json` 取得版本；测试断言 `--version` 与清单一致。
- 桌面验证器从 `apps/desktop/package.json` 读取预期版本。
- Release Please `extra-files` 列出根目录、所有 `apps/*` 和 `packages/*` manifests。
- 正式 macOS 打包启用 hardened runtime、Developer ID 签名和 API Key 公证；本地目录包仍显式使用临时签名且禁用公证。
- Release 工作流先运行 Release Please。新 Release 或手动草稿标签触发并行制品作业；最终作业运行 `verify-release-assets.mjs`、生成 SHA-256、上传草稿并在所有门禁完成后转为公开 latest。
- Taskfile 增加 `release:verify`，根 `check` 纳入版本与自动化验证。
- 更新双语维护者文档和 AGENTS：Release Please 是唯一版本入口，不手工发标签，不绕过草稿、签名、公证和清单门禁。

验证：

```sh
pnpm vitest run scripts/automation.test.ts apps/cli/src/index.test.ts
task release:verify
task desktop:verify
task vscode:verify
```

### 第三步：提交发行流水线

```sh
PREK_HOME=/private/tmp/fafa-prek-cache prek run --all-files
git add .github/workflows/release.yml .release-please-manifest.json release-please-config.json scripts package.json Taskfile.yml apps/cli apps/desktop apps/docs AGENTS.md
git commit -m "ci(release): 自动生成并验证 GitHub Release" -m "变更：
- 统一 CLI、桌面端、VSIX 与 Release Please 的产品版本来源。
- 增加草稿 Release、签名公证的 macOS 双架构制品、四平台 VSIX、SHA-256 清单、失败恢复和可选 Marketplace 发布。

验证：
- pnpm vitest run scripts/automation.test.ts apps/cli/src/index.test.ts
- task release:verify
- task desktop:verify
- task vscode:verify
- PREK_HOME=/private/tmp/fafa-prek-cache prek run --all-files"
```

## 任务五：全量验证、视觉验收和 GitHub 端到端检查

**文件：**

- 可能修改：前述任务中暴露问题的文件

### 第一步：执行新鲜的全量本地验证

```sh
pnpm check
FAFA_DOCS_BASE=/fafa/ task docs:verify
task ci:verify
task release:verify
task desktop:verify
task vscode:verify
PREK_HOME=/private/tmp/fafa-prek-cache prek run --all-files
```

预期：全部命令退出码为 0，Git 状态不包含 `out/`、`release/`、`.fafa/`、文档构建产物或缓存。

### 第二步：完成文档站点视觉验收

- 使用 VitePress 预览服务检查 1440px 桌面宽度与 390px 移动宽度。
- 核对首页、导航、侧边栏、语言切换、本地搜索、代码块、链接焦点和移动菜单。
- 如发现问题，先补充契约测试，再修复并提交 `fix(docs): ...`。

### 第三步：推送并验证 GitHub 自动化

```sh
git push origin main
gh api --method POST repos/elonzh/fafa/pages -f build_type=workflow
gh run list --repo elonzh/fafa --limit 20
```

- 等待 `ci.yml` 和 `docs.yml` 完成；发现远端特有故障时先建立回归测试再修复、提交和推送。
- 确认 Pages 环境与站点 URL 可访问，并检查中英文首页。
- 确认 Release Please 创建或更新 Release PR；不手工合并版本 PR。
- 不得在 Apple 签名 Secrets 缺失时制造或公开未签名桌面 Release；若外部 Secrets 或私有仓库 Pages 套餐仍缺失，在最终报告中准确列出唯一剩余的仓库环境前置条件。

### 第四步：完成交付审查

- 对 `7bf479b..HEAD` 做需求覆盖、权限、安全、版本和生成物自审。
- 确认所有功能点都有独立中文 Conventional Commit 和完整正文。
- 最终报告已实现功能、实际验证命令、GitHub 运行结果、Pages/Release Please 状态，以及无法由代码生成的外部凭据前置条件。
