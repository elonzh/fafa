# CNB Release Automation Implementation Plan

**Goal:** 在语义化标签推送后，以四平台原生验证和完整附件门禁自动创建 CNB Release。

**Architecture:** 四个平台流水线通过提交附件和 `cnb:resolve` 交付 VSIX，Linux 协调流水线通过 `cnb:await` 汇总制品；共享 Node 脚本验证标签、上传提交附件、管理草稿 Release，并在附件复核后公开。

**Tech Stack:** CNB Pipeline、CNB OpenAPI、Node.js 22、pnpm 11、Vitest、VSCE、prek。

### Task 1: 用失败测试定义发行契约

- 修改 `scripts/__tests__/automation.test.ts`，覆盖五条标签流水线、平台 runner、等待/通知、草稿与公开门禁。
- 新增 CNB API 脚本单元测试，覆盖标签校验、同源限制、草稿复用、附件完整性和失败关闭。
- 先运行定向 Vitest，确认测试因实现缺失而失败。

### Task 2: 实现跨平台 VSIX 验证与 CNB API 脚本

- 把 VSIX 解包验证改为跨平台 Node 实现，避免依赖 Windows 不保证存在的 `unzip`。
- 新增发布环境、提交附件和草稿 Release 管理脚本。
- 保留四平台精确命名和 `SHA256SUMS` 共享规则。

### Task 3: 配置 CNB 标签发行流水线

- 在 `.cnb.yml` 增加四个平台构建流水线和发布协调流水线。
- 所有平台验证成功后才创建草稿；上传与远端复核成功后才公开 latest。
- 更新自动化与发行契约验证器，拒绝缺少平台、等待、校验、草稿或发布后置检查的配置。

### Task 4: 同步长期规则与双语文档

- 更新 `AGENTS.md`、ADR 0014、中英文维护者发行文档和安装文档。
- 明确 runner 标签、标签版本规则、失败关闭行为与恢复边界。

### Task 5: 验证、提交并推送

- 运行定向测试、`task vscode:verify`、CNB YAML/语义/Schema 校验、`pnpm check` 与 `prek run --all-files`。
- 检查未提交生成物和差异。
- 创建中文 Conventional Commit（含完整变更与验证正文），推送当前 `main`。
