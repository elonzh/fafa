# 发布流程

Release Please 是 FaFa 唯一的版本、标签和 GitHub Release 入口。不要手工修改版本、创建发布标签或绕过草稿门禁。

## 仓库 Secrets

macOS 正式发行必须配置：

- `CSC_LINK`
- `CSC_KEY_PASSWORD`
- `APPLE_API_KEY_P8`
- `APPLE_API_KEY_ID`
- `APPLE_API_ISSUER`

建议配置细粒度 `RELEASE_PLEASE_TOKEN`，让 Release PR 能触发普通 PR 检查。可选 `VSCE_PAT` 用于在 GitHub Release 成功后发布四个平台 VSIX 到 Marketplace。微信凭据绝不能进入 CI 或 Release 工作流。

在仓库 Settings → Secrets and variables → Actions 中建立这些 repository secrets，或使用 `gh secret set <NAME> --repo elonzh/fafa` 从标准输入写入。`CSC_LINK` 保存 Developer ID Application 的 P12（electron-builder 支持的 base64/data 形式），`CSC_KEY_PASSWORD` 是其密码；三个 `APPLE_API_*` 值来自具有公证权限的 App Store Connect API Key，其中 `APPLE_API_KEY_P8` 保存 P8 文件内容。不得把任何值写入仓库、日志或 workflow artifact。

若未配置 `RELEASE_PLEASE_TOKEN`，工作流回退到 `GITHUB_TOKEN`。GitHub 不会让该 token 创建的 Release PR 再触发普通工作流，因此推荐 PAT；无 PAT 时需要维护者在 Release PR 上手动重跑必需检查，不能因此跳过合并保护。

## 标准流程

1. 功能提交遵循中文 Conventional Commits，并通过 `pnpm check`。
2. `main` 更新后，Release Please 创建或更新 Release PR，统一修改根目录及全部 workspace 版本和 `CHANGELOG.md`。项目进入 `1.0.0` 前，破坏性变更只提升 `0.x` 的次版本，不得提前生成稳定版主版本。
3. 合并 Release PR 后，Release Please 创建 `v<version>` 标签和草稿 Release。
4. 发行矩阵构建 macOS ARM64/x64 的 DMG、ZIP，以及 `darwin-arm64`、`darwin-x64`、`win32-x64`、`linux-x64` VSIX。
5. macOS 制品通过 `codesign`、`spctl`、公证和 stapling；汇总作业拒绝缺失或重名文件并生成 `SHA256SUMS`。
6. 所有必需门禁通过后才把草稿转为公开 latest Release；随后按 `VSCE_PAT` 是否存在选择发布 Marketplace。

权威发行物共八个：两个架构各一份 DMG 和 ZIP，以及四个平台 VSIX。`SHA256SUMS` 由汇总作业根据这些文件现场生成，不从工作区提交。

## 失败恢复

如果网络、runner 或公证服务临时失败，在 Actions 中手动运行 Release 工作流并输入原标签。恢复入口只接受已经存在且仍为草稿的 Release，会重新构建并覆盖同名附件；已经公开的 Release 不允许覆盖。Apple Secrets 缺失或签名、公证失败时保持草稿，绝不公开临时签名应用。

本地发布配置检查使用：

```sh
task release:verify
```

## 文档站

公开文档站完整使用 Docusaurus，中文源文件位于 `apps/docs/docs`，英文翻译位于 `apps/docs/i18n/en/docusaurus-plugin-content-docs/current`。本地修改后运行：

```sh
task docs:verify
FAFA_DOCS_BASE=/fafa/ task docs:verify
```

第二条命令复现 GitHub Pages 子路径构建；验证会同时检查 28 个中英文页面、站内链接、本地搜索索引和内部文档隔离。构建输出 `apps/docs/build` 只用于预览和部署，不提交到仓库。

### 容器镜像

文档站也可以构建为只包含静态文件的非 root Nginx 镜像：

```sh
task docs:container:build
podman run --rm -p 8080:8080 localhost/fafa-docs:dev
```

容器在 `8080` 端口提供站点，并通过 `/healthz` 暴露健康检查。镜像默认部署在根路径；部署到子路径时运行 `FAFA_DOCS_BASE=/fafa/ task docs:container:build`，该值必须以 `/` 开始和结束。任务固定使用 Docker 镜像格式，因为 Podman 的默认 OCI 格式不会保留 Containerfile 健康检查。

交付前运行以下命令。它会实际使用 Podman 构建镜像、以随机本机端口启动容器，并检查非 root 用户、镜像健康检查、中英文首页和无扩展名文档路由：

```sh
task docs:container:verify
```
