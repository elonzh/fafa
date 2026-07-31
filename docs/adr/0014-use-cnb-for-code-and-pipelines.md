# ADR 0014：使用 CNB 托管代码并运行流水线

## 状态

已接受，取代 ADR 0012 与既有发行决策中关于 GitHub Actions、GitHub Pages、Dependabot、Release Please 和 GitHub Release 的平台选择；Docusaurus、CLI/VS Code 产品边界与四平台发行物完整性要求保持不变。

## 决策

FaFa 的权威仓库迁移到 `https://cnb.cool/elonzh/fafa`，根目录 `.cnb.yml` 是唯一远端流水线配置。Pull Request 使用 CNB Linux amd64 runner 执行完整 `pnpm check`，`main` 推送在相同门禁后追加 Linux VSIX 原生验证和 Docusaurus 静态输出归档。GitHub 专属自动化全部移除，不维护双平台流水线。

CNB SaaS 只提供 Linux 容器节点，不能验证包含 Sharp 原生二进制的 macOS 与 Windows VSIX。因此 `main` 仍只把 `linux-x64` VSIX 和文档压缩包作为 Commit 开发附件。正式发行使用组织自托管 macOS/Windows runner 与 SaaS Linux runner：维护者推送严格匹配仓库版本的标签后，四个平台并行构建并原生验证，协调流水线汇总四个平台 VSIX、生成 `SHA256SUMS`，先创建草稿，再在附件上传和远端复核完成后公开 latest Release。

自动化不修改版本、不创建标签，也不维护仓库内 `CHANGELOG.md`。平台制品通过当前提交的短期附件在同一次标签构建中交换；任一 runner、制品、校验或 API 操作失败时，公开阶段不会执行。CNB OpenAPI 只使用流水线临时令牌，预签名上传和确认地址受到 HTTPS 与同源约束。

## 后果

- 远端检查不再依赖 GitHub 账户 Actions 额度或 Pages 权限。
- Docusaurus 仍是唯一文档站实现，但在选定新部署终点前只构建和归档，不声明失效的公开站点 URL。
- CNB Pull Request 流水线没有密钥导入，不能访问微信或发行凭据。
- 版本与标签仍由维护者明确控制；满足 runner 前置条件的标签推送会自动生成完整 Release，不能以 Linux 开发附件替代正式四平台 Release。
