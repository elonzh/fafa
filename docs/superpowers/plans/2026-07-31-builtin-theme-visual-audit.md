# Built-in Theme Visual Audit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the confirmed Official Document theme defects and make all built-in themes pass a repeatable day/night visual audit at 390px and 760px.

**Architecture:** Keep theme behavior in the shared renderer CSS and add a validation-only matrix runner to the existing `creating-fafa-themes` skill. The runner discovers presets through the CLI, builds the standard fixture, reuses the exporter browser-runtime resolver, and applies day/night colors only to the temporary review shell.

**Tech Stack:** Node.js 22, TypeScript, Vitest, CSS, FaFa CLI, `playwright-core`, Prek.

## Global Constraints

- Work directly on the current `main` branch because the user explicitly requested no new branch.
- Night mode remains a VS Code preview diagnostic and must not be written to Markdown, front matter, project configuration, formal exports, or WeChat HTML.
- Night review changes only the page canvas and preview container; it must not recolor or invert article content, images, Mermaid, or LaTeX.
- Browser resolution must reuse `@fafa/exporter`; Chromium launch must use `chromiumSandbox: true`; the audit must never download a browser.
- Built-in theme CSS remains authoritative in `packages/renderer-wechat/themes`.
- Generated review projects, PNGs, HTML, JSON reports, `.fafa`, `out`, and `release` must not be committed.
- Every production behavior change starts with a failing test and records its red/green command evidence.

---

### Task 1: Add the validation-only theme matrix runner

**Files:**

- Create: `skills/creating-fafa-themes/scripts/render-theme-matrix.mjs`
- Modify: `scripts/__tests__/theme-skill.test.ts`
- Modify: `skills/creating-fafa-themes/SKILL.md`
- Modify: `skills/creating-fafa-themes/references/theme-contract.md`
- Modify: `AGENTS.md`

**Interfaces:**

- Consumes: built `apps/cli/dist/bin.js`, `fafa --json theme list`, `prepare-validation-project.mjs`, `@fafa/exporter` browser runtime inspection, and `playwright-core`.
- Produces: `parseArguments(argv)`, `screenshotFilename(theme, appearance, width)`, `createReviewDocument(previewHtml, appearance)`, and a CLI that writes `theme-review-report.json`.

- [ ] **Step 1: Write failing script contracts**

Import the new module from `scripts/__tests__/theme-skill.test.ts` and assert:

```ts
expect(screenshotFilename("official", "night", 390)).toBe("official-night-390.png");
expect(createReviewDocument(source, "night")).toContain("background:#111827");
expect(createReviewDocument(source, "night")).toContain(".shell{background:#191919");
expect(createReviewDocument(source, "night")).not.toMatch(/\\.fafa-article|filter\\s*:/u);
expect(() => parseArguments(["--out", output, "--width", "480"])).toThrow("未知参数");
```

Add an execution test that points `--out` at a non-empty directory and expects a refusal without deleting its sentinel file.

- [ ] **Step 2: Run the focused test and verify RED**

Run:

```sh
pnpm exec vitest run scripts/__tests__/theme-skill.test.ts
```

Expected: FAIL because `render-theme-matrix.mjs` does not exist.

- [ ] **Step 3: Implement pure document and argument helpers**

Implement:

```js
export function screenshotFilename(theme, appearance, width) {
  return `${theme}-${appearance}-${width}.png`;
}

export function createReviewDocument(previewHtml, appearance) {
  const environment =
    appearance === "night"
      ? "html,body{background:#111827;color-scheme:dark}.shell{background:#191919"
      : "html,body{background:#fff;color-scheme:light}.shell{background:#fff";
  return previewHtml.replace("</head>", `<style>${environment};box-shadow:none}</style></head>`);
}
```

`parseArguments` accepts only `--out`, optional `--fafa` and optional `--browser-path`, resolves paths, and rejects duplicate or unknown flags.

- [ ] **Step 4: Implement matrix orchestration**

The executable path must:

1. refuse a non-empty output directory;
2. run `theme list` and validate every returned ID against `/^[a-z0-9]+(?:-[a-z0-9]+)*$/`;
3. prepare one project per preset;
4. run `check` and `render` for the standard fixture;
5. inspect the browser runtime once without installation;
6. launch Chromium with `{ executablePath | channel, chromiumSandbox: true }`;
7. block all HTTP(S) requests;
8. capture `day` and `night` full-page PNGs at widths `390` and `760`, DPR 2;
9. close page, context, and browser resources on success or failure;
10. atomically write `theme-review-report.json`.

- [ ] **Step 5: Document the four-quadrant workflow and durable rule**

Update the skill commands to use:

```sh
node <skill-root>/scripts/render-theme-matrix.mjs --out "$review_root"
```

Require actual inspection of all four images for each modified theme and all built-ins when `base.css` changes. Record the same durable rule in `AGENTS.md`.

- [ ] **Step 6: Run focused checks and commit**

Run:

```sh
pnpm exec vitest run scripts/__tests__/theme-skill.test.ts
pnpm format:check
pnpm lint
git diff --check
```

Commit the independently usable audit tooling with a Chinese Conventional Commit body listing actual results.

### Task 2: Fix shared layout and Official Document semantics

**Files:**

- Modify: `packages/renderer-wechat/src/__tests__/index.test.ts`
- Modify: `packages/renderer-wechat/themes/base.css`
- Modify: `packages/renderer-wechat/themes/official.css`
- Modify: `apps/docs/docs/reference/themes.md`
- Modify: `apps/docs/i18n/en/docusaurus-plugin-content-docs/current/reference/themes.md`

**Interfaces:**

- Consumes: shared `.fafa-*` semantic markup and CSS inlining.
- Produces: explicit light article surface, compact list layout, nested-paragraph reset, unique Official H3 decoration, undecorated Official quotes, and deep-red Official emphasis.

- [ ] **Step 1: Write failing renderer regressions**

Render list, quote, H3 and strong content with `official`, extract their element style attributes, and assert:

```ts
expect(articleStyle).toContain("background: #fff");
expect(listStyle).toContain("padding-left: 1.2em");
expect(listParagraphStyle).toContain("text-indent: 0");
expect(quoteStyle).not.toContain("border-left");
expect(quoteParagraphStyle).toContain("text-indent: 0");
expect(h3Style).toContain("border-left: 3px solid #9f1239");
expect(strongStyle).toContain("color: #9f1239");
```

Render every preset and assert each article has the explicit light surface.

- [ ] **Step 2: Run the renderer test and verify RED**

Run:

```sh
pnpm exec vitest run packages/renderer-wechat/src/__tests__/index.test.ts
```

Expected: FAIL on the new background, compact-list, quote and emphasis assertions.

- [ ] **Step 3: Implement shared structural fixes**

In `base.css`:

```css
.fafa-article {
  background: #fff;
}

.fafa-list {
  padding-left: 1.2em;
}

.fafa-list-item > .fafa-paragraph {
  margin: 0.2em 0;
}

.fafa-quote .fafa-paragraph,
.fafa-list .fafa-paragraph,
.fafa-table-cell .fafa-paragraph {
  text-indent: 0;
}
```

- [ ] **Step 4: Implement Official Document fixes**

Remove the quote border, keep its neutral background, change strong text to `#9f1239`, and reduce article rhythm to `line-height: 1.88` and `letter-spacing: 0.02em`.

- [ ] **Step 5: Update bilingual theme descriptions and run focused checks**

Document that Official uses red emphasis and a quiet borderless quote panel. Run:

```sh
pnpm exec vitest run packages/renderer-wechat/src/__tests__/index.test.ts
pnpm --filter @fafa/renderer-wechat typecheck
pnpm exec vitest run scripts/__tests__/documentation.test.ts
```

Expected: all commands pass.

### Task 3: Render and correct all seven built-in themes

**Files:**

- Potentially modify, based only on inspected screenshots:
  - `packages/renderer-wechat/themes/default.css`
  - `packages/renderer-wechat/themes/minimal.css`
  - `packages/renderer-wechat/themes/warm.css`
  - `packages/renderer-wechat/themes/tech.css`
  - `packages/renderer-wechat/themes/elegant.css`
  - `packages/renderer-wechat/themes/green.css`
  - `packages/renderer-wechat/themes/official.css`
- Modify matching renderer assertions when a theme-specific regression is found.

**Interfaces:**

- Consumes: the matrix runner from Task 1 and standard fixture.
- Produces: reviewed final CSS and 28 inspected screenshots outside the repository.

- [ ] **Step 1: Build CLI and run the first matrix**

Run:

```sh
task cli:build
review_root="$(mktemp -d)"
node skills/creating-fafa-themes/scripts/render-theme-matrix.mjs --out "$review_root"
```

Expected: report contains seven themes and 28 PNGs.

- [ ] **Step 2: Inspect all first-pass images**

View every 390px and 760px image for `default`, `minimal`, `warm`, `tech`, `elegant`, `green`, and `official` in both modes. Record concrete defects by theme; do not infer visual quality from file existence.

- [ ] **Step 3: Add one failing regression per newly found CSS defect**

For each defect requiring a CSS change, add the smallest style assertion to `packages/renderer-wechat/src/__tests__/index.test.ts`, run the focused test, and confirm the expected failure before editing CSS.

- [ ] **Step 4: Apply minimal theme-specific fixes and verify GREEN**

Change only the CSS responsible for observed hierarchy, spacing, overflow, contrast, or static-media issues. Re-run:

```sh
pnpm exec vitest run packages/renderer-wechat/src/__tests__/index.test.ts
```

- [ ] **Step 5: Rebuild and inspect the final matrix**

Build the CLI again, render to a fresh empty directory, and inspect all 28 final PNGs. The final report must contain no failed `check`, `render`, browser, or screenshot stage.

### Task 4: Complete repository verification and commit

**Files:**

- Modify: `docs/superpowers/plans/2026-07-31-builtin-theme-visual-audit.md` to mark executed steps.

**Interfaces:**

- Consumes: Tasks 1–3.
- Produces: verified commits on `main` with no generated review artifacts.

- [ ] **Step 1: Run all mandatory verification**

Run:

```sh
CI=true pnpm check
CI=true task vscode:verify
CI=true prek run --all-files
git diff --check
git status --short
```

Expected: all commands exit 0; status contains only intended source, test, documentation and plan files.

- [ ] **Step 2: Re-read the design and requirements**

Confirm the final diff covers all three reported Official defects, all seven built-ins, both appearances, both widths, real image inspection, bilingual docs, the skill workflow, and the durable `AGENTS.md` rule.

- [ ] **Step 3: Commit the theme corrections**

Create a Chinese Conventional Commit with:

```text
fix(theme): 修正内置主题排版与双模式可读性

变更：
- ...

验证：
- ...
```

Do not stage generated review directories or screenshots.
