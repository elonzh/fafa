# CNB 自动发行设计

## 目标

当维护者推送与仓库版本一致的 `v<version>` 标签时，CNB 自动构建、验证并发布完整 Release。流水线不自动修改版本或创建标签，也不把 `main` 的 Linux 开发附件当作正式发行物。

## 流程

`tag_push` 同时启动四条平台构建流水线和一条发布协调流水线：

1. `darwin-arm64`、`darwin-x64`、`linux-x64`、`win32-x64` 分别在匹配系统和架构的 runner 上验证 Node.js 22、pnpm 11、标签版本、完整质量门禁与 VSIX 原生能力。
2. 各平台把唯一的 VSIX 上传为当前提交的短期附件，成功后通过 `cnb:resolve` 通知协调器。
3. 协调器使用 `cnb:await` 等待四个平台，下载精确命名的四个 VSIX，拒绝缺失、重名和额外文件，并生成 `SHA256SUMS`。
4. 协调器调用 CNB OpenAPI 创建或复用同一标签、同一提交的草稿 Release，上传四个 VSIX 与校验和。
5. 协调器重新读取 Release，确认草稿状态、标签、提交和五个附件均正确后，才把 Release 转为公开并标记 latest。

任一平台没有 runner、构建失败、原生验证失败、等待失败、附件不完整或 OpenAPI 返回异常时，公开步骤都不会执行。已创建的草稿可供排障，但不得被不完整流程公开。

## Runner 约定

CNB SaaS 的 Linux 构建使用 `cnb:arch:amd64`。组织自托管节点使用以下稳定标签：

- `fafa:darwin-arm64`
- `fafa:darwin-x64`
- `fafa:win32-x64`

自托管节点直接在宿主机执行脚本，必须预装 Node.js 22、Corepack、Git 和系统需要的基础工具。流水线会激活并验证 pnpm 11，不通过时失败关闭。

## 发布 API 边界

仓库脚本只读取流水线自动注入的 `CNB_TOKEN`、`CNB_API_ENDPOINT`、`CNB_REPO_SLUG`、`CNB_COMMIT` 与 `CNB_BRANCH`。令牌不得写入日志或文件；预签名上传地址只允许使用 HTTPS，上传确认地址必须保持在配置的 CNB API 同源下。

提交附件仅作为同一次构建内的平台制品交换通道，使用短期 TTL。Release 附件永久保存。重复执行只允许复用同一标签、同一提交的草稿；已公开 Release、提交不一致或同名内容不一致时必须停止。

## 发布说明与版本

流水线使用 CNB changelog 插件生成本次发行说明，不在仓库中维护 `CHANGELOG.md`。标签必须严格等于根 `package.json` 的 `v<version>`；所有 workspace manifest 继续保持同版本。版本号和标签仍由维护者明确修改与推送，自动化只消费标签并创建 Release。
