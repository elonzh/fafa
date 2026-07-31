# 构建与发布

FaFa 的权威仓库位于 [CNB `elonzh/fafa`](https://cnb.cool/elonzh/fafa)，根目录 `.cnb.yml` 是唯一远端流水线配置。不要重新增加 GitHub Actions、Dependabot 或 Release Please 并行维护第二套自动化。

## Pull Request 与 main

Pull Request 流水线使用 Node.js 22、pnpm 11 和 CNB Linux amd64 runner，安装冻结锁文件依赖并运行完整 `pnpm check`。它不导入密钥仓库，不读取微信、Marketplace 或发行凭据，也不运行真实微信公众号集成测试。

`main` 推送执行相同质量门禁，随后：

1. 构建并验证当前 `linux-x64` VSIX，包括实际 Sharp PNG 转换、MathJax、Playwright Core 和打包内容检查。
2. 将 Docusaurus 静态输出打包为 `fafa-docs-<commit>.tar.gz`。
3. 把 Linux VSIX 与文档压缩包上传为 CNB Commit 构建附件。

本地自动化配置检查使用：

```sh
task ci:verify
```

每次修改 `.cnb.yml` 后还必须使用仓库开发约定指定的 CNB 校验器完成 YAML、语义与 Schema 三项检查。

## 自动 Release

项目仍处于开发阶段，流水线不会修改版本号或创建标签。`main` 的 Linux VSIX 是开发构建附件，不是正式发行物。需要正式发行时，先确保根目录与所有 workspace 的版本一致，再由维护者推送严格匹配的 `v<version>` 标签。

CNB SaaS runner 只提供 Linux 容器节点，而 FaFa VSIX 包含 Sharp 原生二进制；Linux 不能替代 macOS 或 Windows 执行真实原生验证。正式标签流水线要求 `elonzh` 组织在线提供以下自托管 runner 标签：

- `fafa:darwin-arm64`
- `fafa:darwin-x64`
- `fafa:win32-x64`

这些节点必须预装 Node.js 22、Corepack、Git 和系统基础工具；流水线会激活并验证 pnpm 11。标签推送后，四个平台分别构建和原生验证 VSIX，并以当前提交的短期附件交给发布协调器。协调器等待四个平台，拒绝缺失、重名或额外文件，生成 `SHA256SUMS` 和临时发行说明，然后：

1. 创建或复用同一标签、同一提交的草稿 Release；
2. 上传四个平台 VSIX 与 `SHA256SUMS`；
3. 重新读取远端 Release，复核标签、提交、草稿状态、附件名称与非空大小；
4. 全部通过后才公开并标记为 latest。

任一 runner、构建、原生验证、等待、上传或复核失败时都不会公开 Release。流水线使用自动注入的短期 `CNB_TOKEN` 调用官方 OpenAPI，不需要配置长期发行密钥。不要手工公开不完整草稿；Marketplace 发布仍只能发生在完整 CNB Release 之后。

本地发行边界检查使用：

```sh
task release:verify
```

修改 `.cnb.yml` 后还要运行 CNB 配置校验器。只有三个自托管 runner 均在线且本地门禁通过后，才应推送正式标签。

## 文档站

公开文档完整使用 Docusaurus，中文源文件位于 `apps/docs/docs`，英文翻译位于 `apps/docs/i18n/en/docusaurus-plugin-content-docs/current`。当前 CNB 流水线负责构建、验证并归档静态输出，不把它部署到 GitHub Pages。

本地修改后运行：

```sh
task docs:verify
FAFA_DOCS_BASE=/fafa/ task docs:verify
```

构建输出 `apps/docs/build` 只用于预览、附件归档或后续部署，不提交到仓库。需要部署到具体域名时，通过 `FAFA_DOCS_URL` 设置站点 URL，通过 `FAFA_DOCS_BASE` 设置子路径，并在同一 CNB 流水线中增加经过验证的部署阶段。

### 容器镜像

文档站也可以构建为只包含静态文件的非 root Nginx 镜像：

```sh
task docs:container:build
podman run --rm -p 8080:8080 localhost/fafa-docs:dev
```

容器在 `8080` 端口提供站点，并通过 `/healthz` 暴露健康检查。镜像默认部署在根路径；部署到子路径时运行 `FAFA_DOCS_BASE=/fafa/ task docs:container:build`，该值必须以 `/` 开始和结束。任务固定使用 Docker 镜像格式，因为 Podman 的默认 OCI 格式不会保留 Containerfile 健康检查。

交付前运行 `task docs:container:verify`，实际验证镜像、非 root 用户、健康检查、中英文首页和无扩展名文档路由。
