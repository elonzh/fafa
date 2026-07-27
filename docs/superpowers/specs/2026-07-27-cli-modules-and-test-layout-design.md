# CLI 模块化与测试目录设计

## 目标

在不改变 FaFa CLI 命令、参数、退出码、人类可读输出和 JSON 协议的前提下，拆分
`apps/cli/src/index.ts` 的职责，并将仓库测试从实现文件同级位置迁移到源码目录内的
`__tests__/` 子目录。

## CLI 边界

`apps/cli/src/index.ts` 仅保留公共导出和 CLI 运行入口。其余职责按以下边界组织：

- `i18n.ts`：CLI 翻译资源、显式语言参数解析、语言校验和翻译器创建。
- `io.ts`：标准输入输出适配、成功或失败协议输出、诊断输出和退出码映射。
- `context.ts`：全局选项、当前语言、项目与用户配置目录解析，以及应用服务生命周期。
- `article.ts`：stdin 文稿构建、诊断校验和预览文件名等文章命令共享能力。
- `commands/*.ts`：按项目、样式、文稿、草稿、操作记录和账号分组注册 Commander 命令。
- `program.ts`：组装根命令、全局选项和各命令组。

命令模块只编排 `packages/application` 及下层共享能力，不复制渲染、配置、素材或草稿规则。
翻译资源由 CLI 自身维护，但语言规范化和插值继续复用 `packages/i18n`。

## 测试目录

测试按被测 workspace 归属：

- 应用测试放在 `apps/<name>/src/__tests__/`。
- 包测试放在 `packages/<name>/src/__tests__/`。
- 仓库脚本和自动化契约测试放在 `scripts/__tests__/`。

迁移只调整文件位置、相对导入、Vitest 匹配规则和 TypeScript 检查范围，不改变测试语义。
真实微信公众号集成测试仍由专用脚本显式启用，普通测试不得访问远端。

## 验证

先运行现有 CLI 测试记录行为基线。新增 CLI i18n 单元测试并确认在模块不存在时失败，再实现
模块化拆分使其通过。迁移全部测试后运行受影响测试、`pnpm check`、`task vscode:verify` 和
`prek run --all-files`。
