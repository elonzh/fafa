# CNB 仓库与流水线迁移设计

## 目标

将 FaFa 的权威代码托管与持续集成从 GitHub 迁移到 `https://cnb.cool/elonzh/fafa`，用仓库根目录的 `.cnb.yml` 统一执行 Pull Request 和 `main` 推送检查，同时移除 GitHub Actions、Dependabot 与 Release Please 的运行时依赖。

## 迁移边界

- 当前仓库完整 Git 历史迁移到 CNB 私有仓库 `elonzh/fafa`，本地 `origin` 最终指向 CNB。
- `.cnb.yml` 是唯一远端流水线配置。Pull Request 与 `main` 推送使用 Node.js 22、pnpm 11 和 Linux amd64 CNB runner。
- Pull Request 只运行无密钥的完整质量门禁，不读取微信、Marketplace 或发行凭据，不运行真实微信公众号集成测试。
- `main` 推送在完整质量门禁之后构建并验证当前 Linux 平台 VSIX，把 VSIX 和 Docusaurus 静态输出压缩包作为 Commit 构建附件保存。
- GitHub Pages 不再部署。Docusaurus 源码仍是唯一公开文档源和可部署静态站点，但在确定新的站点终点前，流水线只构建、验证并归档输出。
- GitHub Actions、Dependabot、Release Please 配置和 GitHub 专属发布入口全部移除；README、包元数据、示例链接和 Docusaurus 导航改为 CNB。

## 流水线结构

`.cnb.yml` 使用 YAML 锚点复用 Node 构建环境和安装步骤：

1. `main.pull_request` 的 `quality` Pipeline 安装冻结锁文件依赖并运行 `pnpm check`。
2. `main.push` 的 `build` Pipeline运行相同质量门禁，然后执行 `pnpm --filter fafa-vscode... build` 与 `pnpm --dir apps/vscode package:verify`。
3. `main.push` 把 `apps/docs/build` 打包为 `release/fafa-docs-<commit>.tar.gz`，再用 CNB attachments 插件上传 Linux VSIX 与文档压缩包。
4. pnpm store 使用 CNB 节点卷缓存；`node_modules` 不跨构建复用，避免锁文件或平台原生依赖变化导致污染。

## 发布边界

FaFa VSIX 包含 Sharp 原生二进制，现有验证会实际执行 PNG 转换。CNB SaaS runner 只提供 Linux 容器节点，不能等价验证 `darwin-arm64`、`darwin-x64` 和 `win32-x64` 包。因此本次迁移不创建 `tag_push` 或 `git:release` 流水线，也不发布只有 Linux 制品的不完整版本。

正式 CNB Release 必须在组织接入对应 macOS 与 Windows 自托管 runner 后另行启用，并继续满足以下门禁：

- 每个平台在目标系统上构建并执行 VSIX 原生素材验证；
- 发行物必须恰好包含四个平台 VSIX；
- 汇总后生成并验证 `SHA256SUMS`；
- 所有制品齐全前不得创建或公开 CNB Release；
- Marketplace 发布只能发生在完整 CNB Release 之后。

当前开发阶段的版本号保持不变，不创建标签或 Release。

## 本地契约与验证

- `scripts/automation-contract.mjs` 解析 `.cnb.yml`，检查触发事件、Node/pnpm 版本、完整门禁、Linux VSIX、附件路径、缓存与敏感信息隔离。
- `scripts/release-contract.mjs` 继续验证全部 workspace 版本一致、四平台发行物清单、CLI/VSIX 版本来源和跨平台文件 URL 安全，同时拒绝当前流水线提前出现 `tag_push` 或 `git:release`。
- `scripts/__tests__/automation.test.ts` 先以失败测试描述 CNB 契约，再实现验证器和配置。
- `.cnb.yml` 与可选 `.cnb/web_trigger.yml` 必须通过 `cnb-pipeline` Skill 的 YAML、语义和 Schema 校验器。
- 交付前运行 `pnpm check`、`task vscode:verify` 和 `prek run --all-files`。

## 仓库创建与推送

CNB CLI 当前令牌可读取 `elonzh` 组织，但缺少创建仓库所需的 `group-resource:rw` scope。代码迁移不降低本地完成度：先完成、验证并提交所有配置，再在具备创建权限时创建等价私有仓库、切换 `origin` 并推送 `main` 与现有标签。若权限仍未恢复，最终只报告这一项外部阻塞，不回退到 GitHub 双写。
