# 构建与发布

FaFa 的公开权威仓库位于 [GitHub `elonzh/fafa`](https://github.com/elonzh/fafa)，`.github/workflows/` 下的 GitHub Actions 工作流是唯一远端自动化配置。

## Pull Request 与 main

`ci.yml` 工作流在 Pull Request 与 `main` 推送时使用 Node.js 22 与 pnpm 11（只读权限、禁用 checkout 凭据持久化）：

1. 在单一 `ubuntu-24.04` runner 上安装冻结锁文件依赖并运行完整 `pnpm check`。
2. 在同一作业中运行 `task cli:verify`，构建并离线验证可发布到 npm 的 `@elonzh/fafa` 单包压缩包（含内置主题、CLI 核心命令与本地 Web 工作台静态产物）。

CI 工作流不读取微信、Marketplace、npm 或发布凭据，也不运行真实微信公众号集成测试。

本地自动化配置检查使用：

```sh
task ci:verify
```

## 自动 Release

项目不自动修改版本号、维护 `CHANGELOG.md` 或引入 Release Please。需要正式发行时，先确保根目录与所有 workspace 的版本一致，再由维护者推送严格匹配的 `v<version>` 标签。

推送任意 `v*` 标签（或在 GitHub Actions 中**从目标标签 `refs/tags/v<version>`** 手动执行 `workflow_dispatch`）会触发 `.github/workflows/release.yml`：

1. **只读验证作业（`validate`）**：校验事件 ref 严格等于 `refs/tags/<tag>`、不可变标签提交 SHA 与工作流 SHA 一致、标签严格等于 `v<package.json version>`，检测该标签的 GitHub Release 状态（`missing` / `draft` / `published`），并在非已公开状态下运行完整 `pnpm check`；
2. **只读打包作业（`cli`）**：按不可变提交 SHA 在 `ubuntu-24.04` 运行 `task cli:verify` 打包并离线验证 `@elonzh/fafa` 压缩包，随后运行 `node scripts/verify-release-assets.mjs` 校验完整无冗余并生成 `SHA256SUMS`；
3. **最小权限发布作业（`publish-release`，无代码 checkout）**：校验下载产物与 `SHA256SUMS`，再次确认远端标签未在运行期间移动，创建或复用草稿 Release（拒绝覆盖已公开 Release），显式上传压缩包与 `SHA256SUMS` 并回读核验草稿附件列表无多余文件，最后公开并标记为 `latest`；
4. **npm 发布作业（`publish-npm`，OIDC `id-token: write`，无静态 `NPM_TOKEN`）**：校验 `SHA256SUMS` 后查询 npm registry：
   - 若 `@elonzh/fafa@<version>` 尚未发布（HTTP 404），执行 `npm publish --provenance --access public`；
   - 若已存在，核对远端 `dist.integrity` 与本次压缩包 SHA-512 一致后跳过（不一致则明确报错）。

### GitHub 已公开后的 npm 失败恢复

如果 GitHub Release 已公开，但 `publish-npm` 因网络、registry 或 OIDC 配置问题失败：

1. **7 天内（artifact 未过期）**：修复问题后在原 workflow run 直接点击 **Re-run failed jobs** 重跑 `publish-npm`；
2. **随时持久恢复（含超过 7 天）**：在 GitHub Actions 页面选择 **Release** 工作流 → **Use workflow from** 选择对应标签（例如 `v0.4.0`，不要选择 `main`）触发 `workflow_dispatch`。工作流检测到 `release_state=published` 后会自动跳过重建与改写 GitHub Release，直接从已公开 Release 下载原 `elonzh-fafa-<version>.tgz` 与 `SHA256SUMS`，校验 SHA-256 与 `dist.integrity` 后完成 OIDC 发布，同时保证 provenance 严格指向该标签提交。

最终交付判据以 `npm view @elonzh/fafa@<version> version dist.integrity` 可见且与 Release 压缩包一致为准。

### npm Trusted Publishing 首次配置

npm Trusted Publishing 需要在 npmjs.com 上已有对应包后才能绑定 GitHub Actions 工作流：

1. 首次发布 `@elonzh/fafa` 时，可在本地登录 npm 后执行 `task cli:publish` 完成首版发布；
2. 登录具包管理权限的 npm 账号，打开 `https://www.npmjs.com/package/@elonzh/fafa/access`，在 **Trusted Publisher** 中绑定 GitHub 仓库 `elonzh/fafa` 与工作流文件 `release.yml`；
3. 此后每次推送 `v<version>` 标签均由 `release.yml` 通过 OIDC 自动发布并附带 provenance，无需配置长期 `NPM_TOKEN` Secret。

本地发行边界与 CLI 打包检查使用：

```sh
task release:verify
task cli:verify
```

## 文档站

公开文档完整使用 Docusaurus，中文源文件位于 `apps/docs/docs`（默认语言 `zh-CN`），英文翻译位于 `apps/docs/i18n/en/docusaurus-plugin-content-docs/current`。`.github/workflows/docs.yml` 将 PR 构建与 `github-pages` 生产并发组隔离，在只读 `build` 作业以 `FAFA_DOCS_BASE=/fafa/` 构建并校验站点，仅在非 PR 的 `main` 运行部署至 GitHub Pages（`https://elonzh.github.io/fafa/`）。

本地修改后运行：

```sh
task docs:verify
FAFA_DOCS_BASE=/fafa/ task docs:verify
```

构建输出 `apps/docs/build` 不提交到仓库。

### 容器镜像

文档站也可以构建为只包含静态文件的非 root Nginx 镜像：

```sh
task docs:container:build
podman run --rm -p 8080:8080 localhost/fafa-docs:dev
```

容器在 `8080` 端口提供站点，并通过 `/healthz` 暴露健康检查。任务固定使用 Docker 镜像格式，因为 Podman 的默认 OCI 格式不会保留 Containerfile 健康检查。交付前运行 `task docs:container:verify`。
