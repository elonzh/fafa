# 构建与发布

FaFa 的公开权威仓库位于 [GitHub `elonzh/fafa`](https://github.com/elonzh/fafa)，`.github/workflows/` 下的 GitHub Actions 工作流是唯一远端自动化配置。

## Pull Request 与 main

`ci.yml` 工作流在 Pull Request 与 `main` 推送时使用 Node.js 22 与 pnpm 11：

1. 在 `ubuntu-24.04` 安装冻结锁文件依赖并运行完整 `pnpm check`。
2. 在 `macos-15`、`macos-15-intel`、`ubuntu-24.04` 与 `windows-2025` 四个平台分别运行 `task vscode:verify`，执行真实 Sharp PNG 转换、MathJax、Playwright Core 与打包内容检查。

CI 工作流不读取微信、Marketplace 或发布凭据，也不运行真实微信公众号集成测试。

本地自动化配置检查使用：

```sh
task ci:verify
```

## 自动 Release

项目不自动修改版本号、维护 `CHANGELOG.md` 或引入 Release Please。需要正式发行时，先确保根目录与所有 workspace 的版本一致，再由维护者推送严格匹配的 `v<version>` 标签。

标签推送触发 `.github/workflows/release.yml`：

1. 运行 `pnpm check` 并校验标签严格等于 `v<package.json version>`，随后创建或复用同一标签的草稿 Release（拒绝覆盖已公开 Release）；
2. 在四个平台 runner 上分别原生构建并验证对应 VSIX；
3. 汇总全部四个平台 VSIX，运行 `node scripts/verify-release-assets.mjs` 校验齐全且无重复/冗余文件，并生成 `SHA256SUMS`；
4. 上传全部附件到草稿 Release 后再公开并标记为 `latest`。

本地发行边界检查使用：

```sh
task release:verify
```

## 文档站

公开文档完整使用 Docusaurus，中文源文件位于 `apps/docs/docs`（默认语言 `zh-CN`），英文翻译位于 `apps/docs/i18n/en/docusaurus-plugin-content-docs/current`。`.github/workflows/docs.yml` 在 PR 和 `main` 推送时使用 `FAFA_DOCS_BASE=/fafa/` 构建并校验站点，并在非 PR 运行时部署至 GitHub Pages（`https://elonzh.github.io/fafa/`）。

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
