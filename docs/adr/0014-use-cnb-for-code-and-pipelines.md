# ADR 0014：使用 CNB 托管代码并运行流水线

## 状态

已接受，取代 ADR 0012 与既有发行决策中关于 GitHub Actions、GitHub Pages、Dependabot、Release Please 和 GitHub Release 的平台选择；Docusaurus、CLI/VS Code 产品边界与四平台发行物完整性要求保持不变。

## 决策

FaFa 的权威仓库迁移到 `https://cnb.cool/elonzh/fafa`，根目录 `.cnb.yml` 是唯一远端流水线配置。Pull Request 使用 CNB Linux amd64 runner 执行完整 `pnpm check`，`main` 推送在相同门禁后追加 Linux VSIX 原生验证和 Docusaurus 静态输出归档。GitHub 专属自动化全部移除，不维护双平台流水线。

CNB SaaS 只提供 Linux 容器节点，不能验证包含 Sharp 原生二进制的 macOS 与 Windows VSIX。因此当前开发阶段不创建标签或 Release，只把 `linux-x64` VSIX 和文档压缩包作为 Commit 构建附件。正式发行必须等到组织接入目标 macOS/Windows 自托管 runner，再恢复四平台 VSIX、`SHA256SUMS` 和完整后才发布的失败关闭门禁。

## 后果

- 远端检查不再依赖 GitHub 账户 Actions 额度或 Pages 权限。
- Docusaurus 仍是唯一文档站实现，但在选定新部署终点前只构建和归档，不声明失效的公开站点 URL。
- CNB Pull Request 流水线没有密钥导入，不能访问微信或发行凭据。
- 版本和正式发行暂时保持人工禁用状态；不能以 Linux 开发附件替代正式四平台 Release。
