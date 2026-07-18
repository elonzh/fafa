# FaFa 开发约定

本文件适用于整个仓库。实现、评审和提交改动时，必须同时遵守本文件与用户当前任务中的要求。

## 产品边界

- Markdown front matter、正文、共享片段和本地素材是内容权威来源；不得以平台 HTML 反向覆盖源内容。
- FaFa 的远端终点只能是微信公众号草稿箱。仓库不得增加正式发布接口、`publish` 命令或绕过人工审核的入口。
- 真实草稿写入前必须先完成无副作用预检，并在内容与构建哈希未变化的前提下取得用户明确确认。
- VS Code 扩展以当前打开的目录或多根工作区为管理边界，不维护独立的最近内容库列表，也不递归发现嵌套项目。
- 预览专用交互、脚本和源码定位标记不得进入最终微信公众号 HTML。

## 架构与实现

- CLI、Electron 桌面端、VS Code 扩展和 Codex Skill 必须复用 `packages/application` 及其下层领域能力，不得复制渲染、校验、素材或草稿规则。
- 项目状态只写入 `.fafa/`；该目录是运行时数据，必须保持在 Git 忽略范围内。
- 主题文件和文章素材必须位于项目目录内；继续保留路径越界、危险 URL、原始 HTML 和不兼容微信 CSS 的校验。
- 第三方依赖版本统一声明在 `pnpm-workspace.yaml` 的 catalog 中；各 workspace 包使用 `catalog:`，内部包使用 `workspace:*`。
- 修改现有文件时保留用户无关改动，不执行破坏性 Git 操作，不提交生成的 `out/`、`release/`、`.fafa/` 或缓存目录。

## 开发与验证

- 使用 Node.js 22、pnpm 11 和仓库已有的 Taskfile/Oxc/Vitest/Tsup 工具链。
- 常规改动至少运行受影响包的类型检查和测试；交付前运行 `pnpm check`。
- 修改桌面发行能力后运行 `task desktop:verify`；修改 VS Code 扩展或打包内容后运行 `task vscode:verify`。
- 安装 Git 钩子使用 `prek install`，全库手动检查使用 `prek run --all-files`。
- 测试不得访问真实公众号，除非用户明确要求运行已隔离的远端集成测试并提供所需环境。

## 提交规范

- 所有人工提交遵循 Conventional Commits：

  ```text
  <type>(<scope>): <中文说明>
  ```

- `type` 使用 `feat`、`fix`、`docs`、`refactor`、`test`、`build`、`ci`、`chore`、`perf`、`style` 或 `revert`；`scope` 可省略。
- 标题必须包含明确的中文说明，避免“更新代码”“修复问题”等无法表达范围的描述。
- 标题后空一行，并提供清晰完整的中文正文。正文至少包含：

  ```text
  变更：
  - 说明为什么修改以及主要实现。

  验证：
  - 列出实际执行的检查命令和结果。
  ```

- 破坏性变更使用 `!`，并在 footer 中写明 `BREAKING CHANGE:`。
- 提交前运行 prek；不得使用 `--no-verify` 绕过仓库钩子。

## 维护本文件

- 后续开发中出现新的重要产品边界、架构决策、安全限制、验证流程或提交规则时，必须在同一批改动中更新 `AGENTS.md`。
- 只记录可长期复用的规则，不记录临时路径、一次性故障、个人凭据、具体提交哈希或短期实现状态。
