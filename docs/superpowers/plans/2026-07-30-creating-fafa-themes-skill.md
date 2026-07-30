# FaFa 主题创建技能实现计划

> **For Codex:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 新增一个仓库级 Codex 技能，指导并约束 FaFa 主题的创建、修改和评审，且只有在完成移动与宽屏真实 PNG 渲染检查后才能宣称视觉验证完成。

**Architecture:** 技能位于 `skills/creating-fafa-themes`，复用现有 `fafa` 技能和 CLI，不复制渲染逻辑。一个无第三方依赖的 Node.js 脚本负责在临时目录创建标准验证项目；CLI 完成检查、渲染和 PNG 导出；代理必须实际查看 390px 与 760px 图片并按清单迭代。内置主题仍以 `packages/renderer-wechat/themes` 为权威来源，项目主题仍位于项目目录内。

**Tech Stack:** Codex Skills、Node.js 22、TypeScript、Vitest、FaFa CLI、Taskfile、Docusaurus

---

### Task 1: 用失败测试定义验证项目生成契约

**Files:**

- Create: `scripts/__tests__/theme-skill.test.ts`
- Target: `skills/creating-fafa-themes/scripts/prepare-validation-project.mjs`

**Step 1: Write the failing tests**

在仓库级脚本测试目录新增测试，使用 `node:child_process` 的 `execFile` 调用尚不存在的脚本，并覆盖：

1. 预置主题 ID 会生成完整项目：
   - `fafa.config.yaml`
   - `content/theme-validation.md`
   - `content/assets/theme-validation.svg`
   - 标准输出为包含绝对项目根目录、文章路径、主题引用和 `preset` 来源的 JSON。
2. 自定义 CSS 文件会复制为 `themes/candidate.css`，配置引用复制后的相对路径，标准输出来源为 `file`。
3. 非空目标目录会被拒绝，已有文件保持不变。
4. 路径形态但不存在的主题、非 CSS 文件和非法预置 ID 会被拒绝。

测试通过 `mkdtemp` 创建隔离目录，并在 `afterEach` 中清理。

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm exec vitest run scripts/__tests__/theme-skill.test.ts
```

Expected: FAIL，错误明确指向 `prepare-validation-project.mjs` 尚不存在。

**Step 3: Preserve the red-state evidence**

记录失败命令和根因，后续提交正文只报告最终通过结果，不把预期失败写成验证失败。

### Task 2: 初始化并实现主题创建技能

**Files:**

- Create: `skills/creating-fafa-themes/SKILL.md`
- Create: `skills/creating-fafa-themes/agents/openai.yaml`
- Create: `skills/creating-fafa-themes/assets/theme-validation.md`
- Create: `skills/creating-fafa-themes/assets/theme-validation.svg`
- Create: `skills/creating-fafa-themes/references/theme-contract.md`
- Create: `skills/creating-fafa-themes/scripts/prepare-validation-project.mjs`
- Modify: `scripts/__tests__/theme-skill.test.ts`

**Step 1: Initialize the skill with the official scaffold**

Run:

```bash
python3 /Users/elonzh/.codex/skills/.system/skill-creator/scripts/init_skill.py creating-fafa-themes \
  --path skills \
  --resources scripts,references,assets \
  --interface display_name='创建 FaFa 主题' \
  --interface short_description='创建并通过真实渲染检查 FaFa 微信文章主题' \
  --interface default_prompt='使用 $creating-fafa-themes 创建或改进一个 FaFa 主题，并检查移动与宽屏渲染效果。'
```

Expected: 生成结构合法的技能目录与 `agents/openai.yaml`。

**Step 2: Implement the isolated validation-project generator**

脚本只使用 Node.js 标准库，支持：

```text
node prepare-validation-project.mjs --out <empty-directory> --theme <preset-id-or-css-path>
```

实现约束：

- `--out` 必填；目录不存在时创建，存在时必须为空。
- 预置 ID 只接受小写字母、数字与连字符。
- CSS 路径必须存在、是普通 `.css` 文件，并复制为 `themes/candidate.css`。
- 路径形态但不存在时不得回退成预置 ID。
- 创建失败前完成输入与目标目录预检，不覆盖用户文件。
- 配置固定包含 `contentDirs: [content]`、`codeTheme: github-light` 和 `imageCaption: alt-first`。
- 标准输出只写一行 JSON，便于自动化读取；错误写入标准错误并返回非零退出码。

**Step 3: Create a representative validation fixture**

标准 Markdown 样稿至少覆盖：

- H1 至 H4、短标题、长标题和标点密集标题；
- 短段落、长段落、中英文混排、强调、删除线、链接和行内代码；
- 引用、有序列表、无序列表、任务列表、分隔线和表格；
- TypeScript 围栏代码；
- 本地 SVG 图片及图注；
- Mermaid 图表；
- 行内和块级 LaTeX。

样稿不得用额外空行、原始 HTML 或专用 class 掩盖主题排版问题。

**Step 4: Write the skill workflow and theme contract**

`SKILL.md` 明确以下硬门槛：

1. 先确认目标是内置主题还是项目主题。
2. 阅读 `references/theme-contract.md`，不得绕过共享渲染层。
3. 使用标准样稿；若用户提供真实文章，再增加真实文章验证面。
4. 依次运行 `check`、`render`、390px PNG 导出和 760px PNG 导出。
5. 必须实际查看两张 PNG，检查层级、段落节奏、换行、溢出、图片、代码、表格、Mermaid 和公式。
6. 修复后重新导出并查看；仅 CSS 校验、HTML 输出或测试通过不足以完成视觉验证。
7. `BROWSER_NOT_FOUND` 时报告 HTML 路径和恢复方式，不得下载浏览器、不得宣称视觉验证通过。
8. VS Code 夜间诊断只能作为附加检查，不能替代日间 PNG。

`references/theme-contract.md` 记录稳定主题选择器、微信 CSS 限制、内置主题集成点、测试与文档要求，以及禁止通过改正文掩盖 CSS 缺陷的规则。

**Step 5: Run the focused tests**

Run:

```bash
pnpm exec vitest run scripts/__tests__/theme-skill.test.ts
```

Expected: PASS。

### Task 3: 验证技能结构和真实工作流

**Files:**

- Verify: `skills/creating-fafa-themes/**`

**Step 1: Validate skill metadata**

Run:

```bash
python3 /Users/elonzh/.codex/skills/.system/skill-creator/scripts/quick_validate.py \
  skills/creating-fafa-themes
```

Expected: PASS。

**Step 2: Inspect browser availability without changing it**

Run:

```bash
pnpm fafa --json browser status
```

Expected: 输出可用浏览器或明确的缺失状态；不得自动安装 Chromium。

**Step 3: Generate a real review project**

Run:

```bash
review_root="$(mktemp -d)"
node skills/creating-fafa-themes/scripts/prepare-validation-project.mjs \
  --out "$review_root" \
  --theme official
```

Expected: JSON 指向生成的验证项目和样稿。

**Step 4: Build and export both review widths**

Run:

```bash
pnpm fafa --json --project "$review_root" check content/theme-validation.md
pnpm fafa --json --project "$review_root" render content/theme-validation.md \
  --out "$review_root/theme-validation.html"
pnpm fafa --json --project "$review_root" export content/theme-validation.md \
  --format png \
  --width 390 \
  --out "$review_root/theme-validation-mobile.png"
pnpm fafa --json --project "$review_root" export content/theme-validation.md \
  --format png \
  --width 760 \
  --out "$review_root/theme-validation-wide.png"
```

Expected: 检查与渲染通过，并生成两张 PNG；若浏览器缺失，则按技能规定将视觉验证标记为未完成。

**Step 5: Inspect both PNGs**

使用当前环境的图片查看工具以原始细节查看两张 PNG，记录实际发现：

- 390px 是否存在标题断裂、段落每行字数过少、引用缩进叠加、代码/表格溢出；
- 760px 是否存在正文行长失控、层级松散、空白异常；
- 图片、图注、Mermaid、LaTeX 和代码主题是否清晰。

不得只检查文件存在或像素尺寸。

### Task 4: 接入开发安装与公开文档

**Files:**

- Modify: `Taskfile.yml`
- Modify: `README.md`
- Modify: `apps/docs/docs/guide/installation.md`
- Modify: `apps/docs/i18n/en/docusaurus-plugin-content-docs/current/guide/installation.md`
- Modify: `apps/docs/docs/reference/themes.md`
- Modify: `apps/docs/i18n/en/docusaurus-plugin-content-docs/current/reference/themes.md`
- Modify: `AGENTS.md`

**Step 1: Add both repository skills to development installation**

重构 `dev:install:skill` 与 `dev:uninstall:skill`：

- 同时管理 `fafa` 与 `creating-fafa-themes`。
- 创建链接前先完整预检两个目标，避免只安装一半。
- 已指向正确目录的符号链接保持幂等。
- 冲突文件或错误链接必须拒绝覆盖。
- 卸载只删除指向当前仓库对应技能的符号链接。

**Step 2: Update installation documentation**

中英文安装文档和 README 说明：

- 仓库包含通用 FaFa 操作技能与主题创建技能；
- `task dev:install:skill` 会安装两个开发链接；
- 主题创建技能会生成标准样稿并要求 390px/760px PNG 人工视觉检查。

**Step 3: Update the theme reference**

在中英文主题参考中添加“创建或改进主题”的受支持流程，强调：

- 项目主题路径与内置主题权威目录；
- 真实渲染审阅硬门槛；
- 浏览器运行时按既有显式配置/受管理运行时/channel 规则使用，不随技能捆绑或自动下载。

**Step 4: Record the durable repository rule**

更新 `AGENTS.md`：

- 新建、修改或评审主题必须使用 `creating-fafa-themes` 工作流；
- 至少实际检查 390px 与 760px 日间 PNG；
- 无浏览器时不得把 CSS/HTML/单测结果表述为视觉验证完成。

**Step 5: Verify development install and uninstall**

Run:

```bash
skills_root="$(mktemp -d)"
FAFA_DEV_SKILLS_DIR="$skills_root" task dev:install:skill
ls -l "$skills_root/fafa" "$skills_root/creating-fafa-themes"
FAFA_DEV_SKILLS_DIR="$skills_root" task dev:uninstall:skill
test ! -e "$skills_root/fafa"
test ! -e "$skills_root/creating-fafa-themes"
```

Expected: 两个链接均正确创建并被安全移除。

### Task 5: 完整验证并提交功能

**Files:**

- Verify: all changed files

**Step 1: Run focused and repository checks**

Run:

```bash
pnpm exec vitest run scripts/__tests__/theme-skill.test.ts
pnpm check
task vscode:verify
prek run --all-files
```

Expected: 全部 PASS。

**Step 2: Review the diff**

Run:

```bash
git diff --check
git status --short
git diff --stat
```

确认没有 `.fafa/`、`out/`、`release/`、缓存、临时验证项目或导出 PNG 被纳入版本控制。

**Step 3: Commit the independently reversible feature**

提交标题：

```text
feat(skill): 添加 FaFa 主题创建与渲染验证技能
```

正文至少完整记录：

```text
变更：
- 新增标准主题样稿、验证项目生成器和主题契约，覆盖内置与项目 CSS 主题。
- 将 390px 与 760px PNG 的实际查看设为视觉验证硬门槛，并接入开发安装和中英文文档。

验证：
- pnpm exec vitest run scripts/__tests__/theme-skill.test.ts
- python3 .../quick_validate.py skills/creating-fafa-themes
- 使用 official 主题完成 check、render、390px/760px PNG 导出与图片查看
- pnpm check
- task vscode:verify
- prek run --all-files
```

提交前不得使用 `--no-verify`，提交后确认工作树状态。
