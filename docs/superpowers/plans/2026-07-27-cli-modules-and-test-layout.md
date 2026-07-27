# CLI 模块化与测试目录实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** 保持 CLI 外部行为不变，拆分命令与翻译职责，并将全仓测试迁入源码目录内的 `__tests__/` 子目录。

**Architecture:** `program.ts` 组装 Commander 根命令，`commands/` 按领域注册命令，
`context.ts`、`io.ts` 和 `article.ts` 提供入口共享能力，`i18n.ts` 独立维护 CLI 翻译资源。
Vitest 只发现 workspace 的 `src/__tests__/` 或仓库的 `scripts/__tests__/` 下的测试。

**Tech Stack:** TypeScript、Commander、`@fafa/i18n`、Vitest、Tsup、Oxc。

## Global Constraints

- 不改变命令名、参数、退出码、JSON `command`、错误码或稳定数据字段。
- CLI 命令只编排共享包能力，不复制业务规则。
- 测试不得访问真实微信公众号，真实集成测试仅由显式脚本启用。
- 每个独立功能点通过验证后使用中文 Conventional Commit 和完整正文提交。

---

### Task 1: 提取 CLI 国际化与运行基础设施

**Files:**

- Create: `apps/cli/src/__tests__/i18n.test.ts`
- Create: `apps/cli/src/i18n.ts`
- Create: `apps/cli/src/io.ts`
- Create: `apps/cli/src/context.ts`
- Create: `apps/cli/src/article.ts`

**Interfaces:**

- Produces: `createCliTranslator(locale)`、`resolveCliLocale(value, fallback)`、
  `languageFromArgv(argv)`、`CliContext`、`withService()`、`buildInput()` 和协议输出函数。

- [ ] **Step 1: 编写失败的 CLI i18n 测试**

```ts
expect(createCliTranslator("zh-CN")("app.description")).toContain("本地优先");
expect(resolveCliLocale("en-US", "zh-CN")).toBe("en");
expect(() => resolveCliLocale("fr", "en")).toThrow("Unsupported language");
expect(languageFromArgv(["node", "fafa", "--language=zh-CN"])).toBe("zh-CN");
```

- [ ] **Step 2: 运行测试并确认缺少模块**

Run: `pnpm exec vitest run apps/cli/src/__tests__/i18n.test.ts`

Expected: FAIL，错误指出 `../src/i18n.js` 不存在。

- [ ] **Step 3: 实现翻译、I/O、上下文与文章共享模块**

从现有 `index.ts` 移动相应代码，保持消息键、字符串、错误映射和输出结构原样。

- [ ] **Step 4: 运行 i18n 与现有 CLI 测试**

Run: `pnpm exec vitest run apps/cli/src/__tests__/i18n.test.ts apps/cli/src/__tests__/index.test.ts`

Expected: PASS。

### Task 2: 按职责拆分 CLI 命令

**Files:**

- Create: `apps/cli/src/commands/project.ts`
- Create: `apps/cli/src/commands/style.ts`
- Create: `apps/cli/src/commands/article.ts`
- Create: `apps/cli/src/commands/draft.ts`
- Create: `apps/cli/src/commands/operations.ts`
- Create: `apps/cli/src/commands/account.ts`
- Create: `apps/cli/src/program.ts`
- Modify: `apps/cli/src/index.ts`

**Interfaces:**

- Consumes: Task 1 的 `CliContext`、翻译、协议输出和文章构建能力。
- Produces: `createCli(io, initialLocale)` 与 `runCli(argv, io)` 兼容公共 API。

- [ ] **Step 1: 将每组 Commander 命令移动到对应注册函数**

每个文件导出 `register*Commands(program, context)`，并保持原命令注册顺序。

- [ ] **Step 2: 将 `index.ts` 收敛为公共导出与运行入口**

`index.ts` 重新导出 `CliIo`、`createCli`，并在 `runCli` 中保留统一异常到退出码映射。

- [ ] **Step 3: 运行 CLI 类型检查、测试与构建**

Run: `pnpm --filter @fafa/cli typecheck`

Run: `pnpm exec vitest run apps/cli/src/__tests__`

Run: `pnpm --filter @fafa/cli build`

Expected: 全部 PASS。

### Task 3: 迁移全仓测试目录

**Files:**

- Move: `apps/*/src/*.test.ts` to `apps/*/src/__tests__/*.test.ts`
- Move: `packages/*/src/*.test.ts` to `packages/*/src/__tests__/*.test.ts`
- Move: `scripts/*.test.ts` to `scripts/__tests__/*.test.ts`
- Modify: `apps/*/tsconfig.json`
- Modify: `packages/*/tsconfig.json`
- Modify: `vitest.config.ts`
- Modify: `package.json`
- Modify: `AGENTS.md`

**Interfaces:**

- Produces: 只从源码目录内 `__tests__/` 发现并类型检查测试的仓库约定。

- [ ] **Step 1: 移动测试并更新相对导入**

测试从新目录通过 `../src/...` 或 `../scripts/...` 导入生产代码，测试内容保持不变。

- [ ] **Step 2: 更新测试发现与类型检查配置**

Vitest include 使用：

```ts
[
  "packages/*/src/__tests__/**/*.test.ts",
  "apps/*/src/__tests__/**/*.test.ts",
  "scripts/__tests__/**/*.test.ts",
];
```

各 TypeScript workspace 通过 `src/**/*.ts` 同时覆盖实现与 `src/__tests__/`。

- [ ] **Step 3: 更新真实微信集成测试脚本和长期规则**

`test:integration:wechat` 指向 `packages/application/src/__tests__/wechat.integration.test.ts`；
`AGENTS.md` 记录测试必须放在独立目录的长期约定。

- [ ] **Step 4: 运行完整验证**

Run: `pnpm check`

Run: `task vscode:verify`

Run: `prek run --all-files`

Expected: 全部 PASS，普通测试中的真实微信集成用例保持跳过。
