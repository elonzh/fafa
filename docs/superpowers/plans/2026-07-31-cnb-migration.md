# CNB Repository And Pipeline Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 FaFa 权威仓库与持续集成迁移到 CNB，并以失败关闭方式保留四平台发行门禁。

**Architecture:** 根目录 `.cnb.yml` 复用 Node 22/pnpm 11 构建模板，PR 运行完整质量门禁，`main` 推送追加 Linux VSIX 验证和构建附件。共享 Node 契约脚本解析流水线并拒绝 GitHub 专属配置、敏感凭据和不完整 CNB Release。

**Tech Stack:** CNB Pipeline YAML、Node.js 22、pnpm 11、Vitest、Task、Docusaurus、VSCE、prek。

## Global Constraints

- 不创建或切换开发分支，所有改动保留在当前 `main`。
- 不维护 GitHub 与 CNB 两套流水线。
- Pull Request 不读取微信、Marketplace 或发行凭据，不运行真实微信集成测试。
- 当前开发阶段不修改版本号、不创建标签或 Release。
- 正式发行继续要求四个平台 VSIX 与 `SHA256SUMS`，不能用 Linux runner 假装验证其他系统原生包。

---

### Task 1: 以测试定义 CNB 自动化契约

**Files:**

- Modify: `scripts/__tests__/automation.test.ts`
- Modify: `scripts/automation-contract.mjs`
- Modify: `scripts/verify-automation.mjs`
- Modify: `scripts/release-contract.mjs`
- Modify: `scripts/verify-release.mjs`

**Interfaces:**

- Consumes: 仓库根目录和 YAML 文档。
- Produces: `validateAutomationDocument(cnb)`、`verifyAutomation(repositoryRoot)` 与 `validateReleaseRepository(repositoryRoot)`。

- [ ] **Step 1: Write the failing tests**

  把 GitHub Actions 版本、Pages 权限和 Dependabot 断言替换为 CNB 分支事件、Node 22、pnpm 11、`pnpm check`、Linux VSIX、attachments、敏感信息隔离和禁用不完整 Release 的断言。

- [ ] **Step 2: Run tests to verify RED**

  Run: `pnpm vitest run scripts/__tests__/automation.test.ts`

  Expected: FAIL，因为 `.cnb.yml` 和 CNB 验证接口尚不存在。

- [ ] **Step 3: Implement the contract**

  重写自动化验证器读取 `.cnb.yml`；精简发布验证器，保留版本、四平台清单与入口安全检查，并拒绝 `tag_push`、`git:release` 和 GitHub 专属自动化文件。

- [ ] **Step 4: Run tests to verify GREEN**

  Run: `pnpm vitest run scripts/__tests__/automation.test.ts`

  Expected: PASS。

### Task 2: 实现 CNB 流水线并移除 GitHub 自动化

**Files:**

- Create: `.cnb.yml`
- Delete: `.github/workflows/ci.yml`
- Delete: `.github/workflows/docs.yml`
- Delete: `.github/workflows/release.yml`
- Delete: `.github/dependabot.yml`
- Delete: `.release-please-manifest.json`
- Delete: `release-please-config.json`
- Modify: `Taskfile.yml`
- Modify: `package.json`

**Interfaces:**

- Consumes: `pnpm check`、`apps/vscode` 打包脚本与 Docusaurus build 输出。
- Produces: CNB PR 质量流水线和 `main` 构建附件。

- [ ] **Step 1: Add `.cnb.yml`**

  配置 Node 22 amd64 runner、pnpm store 卷、冻结锁文件安装、PR 完整门禁、`main` Linux VSIX 验证、文档归档和 attachments 上传。

- [ ] **Step 2: Remove GitHub-only automation**

  删除 `.github` 工作流、Dependabot 和 Release Please 配置，更新 Task 与 package 脚本输出文案。

- [ ] **Step 3: Validate CNB configuration**

  Run: `node /Users/elonzh/.agents/skills/cnb-pipeline/validator/validate.js /Users/elonzh/workspace/fafa/.cnb.yml`

  Expected: YAML、语义和 Schema 校验全部通过。

### Task 3: 更新仓库元数据、文档与长期规则

**Files:**

- Modify: `README.md`
- Modify: `apps/vscode/package.json`
- Modify: `apps/docs/docusaurus.config.ts`
- Modify: `apps/docs/docs/guide/installation.md`
- Modify: `apps/docs/docs/maintainers/releasing.md`
- Modify: `apps/docs/i18n/en/docusaurus-plugin-content-docs/current/guide/installation.md`
- Modify: `apps/docs/i18n/en/docusaurus-plugin-content-docs/current/maintainers/releasing.md`
- Modify: `examples/getting-started/content/*.md`
- Modify: `skills/creating-fafa-themes/assets/theme-validation.md`
- Modify: `AGENTS.md`

**Interfaces:**

- Consumes: CNB 仓库 URL 和迁移后的发布边界。
- Produces: 不再引导用户访问 GitHub 的公开资料与开发约定。

- [ ] **Step 1: Replace live repository links**

  把徽章、仓库、源码编辑、安装、示例与主题校验链接改为 `https://cnb.cool/elonzh/fafa`，移除失效的 GitHub Pages 链接。

- [ ] **Step 2: Document CI and release behavior**

  中英文维护文档说明 CNB PR/`main` 流水线、Linux 开发附件和四平台正式发行前置条件。

- [ ] **Step 3: Update durable rules**

  `AGENTS.md` 明确 `.cnb.yml` 唯一权威、PR 密钥隔离、Linux SaaS 边界、四平台失败关闭和 CNB 远端规则。

### Task 4: 完整验证、提交与迁移远端

**Files:**

- Verify: entire repository
- Update external state: CNB `elonzh/fafa` and local `origin`

**Interfaces:**

- Consumes: Tasks 1–3 的最终工作区。
- Produces: 已验证提交，以及权限允许时的 CNB `main` 与标签。

- [ ] **Step 1: Run affected and full checks**

  Run: `node scripts/verify-automation.mjs`

  Run: `node scripts/verify-release.mjs`

  Run: `task docs:verify`

  Run: `task vscode:verify`

  Run: `CI=true pnpm check`

  Run: `prek run --all-files`

  Expected: 全部退出码为 0。

- [ ] **Step 2: Commit with complete Chinese body**

  使用独立设计提交和迁移实现提交；提交正文列出实际验证命令，不使用 `--no-verify`。

- [ ] **Step 3: Create and push CNB repository**

  创建私有 `elonzh/fafa`，把 `origin` 切换为 `https://cnb.cool/elonzh/fafa.git`，推送 `main` 与现有标签。若 token 仍缺少 `group-resource:rw`，保留本地提交并报告唯一阻塞，不恢复 GitHub 双写。
