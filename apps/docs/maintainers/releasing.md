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

## 标准流程

1. 功能提交遵循中文 Conventional Commits，并通过 `pnpm check`。
2. `main` 更新后，Release Please 创建或更新 Release PR，统一修改根目录及全部 workspace 版本和 `CHANGELOG.md`。
3. 合并 Release PR 后，Release Please 创建 `v<version>` 标签和草稿 Release。
4. 发行矩阵构建 macOS ARM64/x64 的 DMG、ZIP，以及 `darwin-arm64`、`darwin-x64`、`win32-x64`、`linux-x64` VSIX。
5. macOS 制品通过 `codesign`、`spctl`、公证和 stapling；汇总作业拒绝缺失或重名文件并生成 `SHA256SUMS`。
6. 所有必需门禁通过后才把草稿转为公开 latest Release；随后按 `VSCE_PAT` 是否存在选择发布 Marketplace。

## 失败恢复

如果网络、runner 或公证服务临时失败，在 Actions 中手动运行 Release 工作流并输入原标签。恢复入口只接受已经存在且仍为草稿的 Release，会重新构建并覆盖同名附件；已经公开的 Release 不允许覆盖。Apple Secrets 缺失或签名、公证失败时保持草稿，绝不公开临时签名应用。

本地发布配置检查使用：

```sh
task release:verify
```
