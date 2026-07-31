# Export Appearance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add explicit day/night appearance to HTML, PDF and PNG exports while preserving shared-build, clean-document and preview-state boundaries.

**Architecture:** Define the stable appearance contract in `@fafa/exporter`, forward it unchanged through `@fafa/application`, and let CLI/VS Code collect a one-shot choice. Night output is a static deep outer canvas with a light article surface; it never captures the Webview, rewrites theme colors, or persists appearance in content or project state.

**Tech Stack:** Node.js 22, TypeScript, Vitest, Commander, VS Code Webview API, Playwright Core, Oxc, Prek.

## Global Constraints

- Work on the current `main` branch; do not create or switch branches.
- `ExportAppearance` values are stable protocol IDs `day` and `night`; UI labels are localized.
- Missing appearance defaults to `day`, preserving existing API and output behavior.
- Appearance is a one-shot export option and result field; it must not enter front matter, project configuration, `.fafa/state.json`, WeChat HTML or draft operations.
- Night output changes only the clean standalone export environment. It must not recolor or invert article text, theme backgrounds, Shiki code, images, Mermaid or LaTeX.
- Export must continue to use the shared application build and must not include Webview menus, synchronization scripts, device shells or source-position attributes.
- HTML export remains browser-free. PDF/PNG retain existing browser resolution, blocked HTTP(S), `playwright-core` and `chromiumSandbox: true`.
- CLI and VS Code must share `exportFilename`; night defaults to `<article-id>-night.<format>`.
- Update bilingual public documentation and the repository FaFa skill.
- Use red-green TDD for every production behavior change.

---

### Task 1: Add the shared export appearance contract

**Files:**

- Modify: `packages/exporter/src/filename.ts`
- Modify: `packages/exporter/src/document.ts`
- Modify: `packages/exporter/src/index.ts`
- Modify: `packages/exporter/src/__tests__/filename.test.ts`
- Modify: `packages/exporter/src/__tests__/document.test.ts`
- Modify: `packages/exporter/src/__tests__/browser-runtime.test.ts`

**Interfaces:**

- Produces: `EXPORT_APPEARANCES`, `ExportAppearance`, `exportFilename(articleId, format, appearance?)`.
- Extends: `CreateExportDocumentOptions.appearance?: ExportAppearance`.
- Extends: `ExportDocumentOptions.appearance?: ExportAppearance`.
- Extends: `ArticleExportResult.appearance: ExportAppearance`.

- [x] **Step 1: Write failing filename and document tests**

Add:

```ts
expect(exportFilename("weekly", "png", "night")).toBe("weekly-night.png");
expect(exportFilename("weekly", "png", "day")).toBe("weekly.png");

const night = createExportDocument({
  title: "Night",
  articleHtml: '<section style="color:#112233">正文</section>',
  width: 390,
  appearance: "night",
});
expect(night).toContain('data-fafa-appearance="night"');
expect(night).toContain("background: #111827");
expect(night).toContain("background: #fff");
expect(night).toContain("color:#112233");
expect(night).not.toMatch(/filter\s*:/u);
expect(night).not.toContain("<script");
```

Extend the browser fixture assertion so `exportDocument({ appearance: "night" })` returns
`appearance: "night"` while an omitted appearance returns `"day"`.

- [x] **Step 2: Run exporter tests and verify RED**

Run:

```sh
pnpm exec vitest run packages/exporter/src/__tests__/filename.test.ts packages/exporter/src/__tests__/document.test.ts packages/exporter/src/__tests__/browser-runtime.test.ts
```

Expected: failures because appearance types, filename suffixes, document attributes and result fields do not exist.

- [x] **Step 3: Implement the minimal shared contract**

In `filename.ts`:

```ts
export const EXPORT_APPEARANCES = ["day", "night"] as const;
export type ExportAppearance = (typeof EXPORT_APPEARANCES)[number];

export function exportFilename(
  articleId: string,
  format: ExportFormat,
  appearance: ExportAppearance = "day",
): string {
  const stem = safeFilename(articleId);
  return `${stem}${appearance === "night" ? "-night" : ""}.${format}`;
}
```

In `document.ts`, default to `day`, add `data-fafa-appearance`, and emit static styles:

```ts
const appearance = options.appearance ?? "day";
const night = appearance === "night";
const canvas = night ? "#111827" : "#fff";
const bodyPadding = night ? "24px 0" : "0";
const minHeight = night ? "calc(100vh - 48px)" : "100vh";
```

Keep `main` at the requested width with a white background, retain article HTML verbatim apart from
source-location removal, and do not add selectors targeting `.fafa-*`.

In `index.ts`, normalize once:

```ts
const appearance = options.appearance ?? "day";
```

Pass it to `createExportDocument` and every `result(...)` call.

- [x] **Step 4: Run exporter tests and typecheck**

Run:

```sh
pnpm exec vitest run packages/exporter/src/__tests__/filename.test.ts packages/exporter/src/__tests__/document.test.ts packages/exporter/src/__tests__/browser-runtime.test.ts
pnpm --filter @fafa/exporter typecheck
```

Expected: all pass.

- [x] **Step 5: Prepare the shared contract for the atomic export feature commit**

Keep the required result-field changes together with application and entry-point consumers so every committed
revision typechecks.

### Task 2: Forward appearance through application and CLI

**Files:**

- Modify: `packages/application/src/index.ts`
- Modify: `packages/application/src/__tests__/index.test.ts`
- Modify: `apps/cli/src/commands/export.ts`
- Modify: `apps/cli/src/i18n.ts`
- Modify: `apps/cli/src/__tests__/index.test.ts`
- Modify: `apps/cli/src/__tests__/i18n.test.ts`

**Interfaces:**

- Extends: `ArticleExportOptions` with `appearance`.
- Adds CLI: `--appearance <appearance>`.
- JSON result adds: `appearance: "day" | "night"`.

- [x] **Step 1: Write failing application and CLI tests**

Application test:

```ts
const exported = await service.exportArticle("content/hello.md", {
  format: "html",
  appearance: "night",
});
expect(exported.appearance).toBe("night");
expect(new TextDecoder().decode(exported.bytes)).toContain('data-fafa-appearance="night"');
```

CLI test:

```ts
const code = await runCli([
  process.execPath,
  "fafa",
  "--project",
  root,
  "--json",
  "export",
  "content/hello.md",
  "--appearance",
  "night",
]);
expect(code).toBe(0);
expect(JSON.parse(stdout).data).toMatchObject({
  appearance: "night",
  output: join(root, ".fafa", "exports", "hello-night.html"),
});
```

Add an invalid `--appearance dusk` case expecting `CONFIG_INVALID` and exit code `2`. Add bilingual
assertions for the option description and invalid-value error.

- [x] **Step 2: Run focused tests and verify RED**

Run:

```sh
pnpm exec vitest run packages/application/src/__tests__/index.test.ts apps/cli/src/__tests__/index.test.ts apps/cli/src/__tests__/i18n.test.ts
```

Expected: failures because application drops appearance and CLI does not define or validate the option.

- [x] **Step 3: Implement application forwarding**

Include `appearance` in `ArticleExportOptions` and pass it to `exportDocument` only when defined:

```ts
...(options.appearance ? { appearance: options.appearance } : {}),
```

- [x] **Step 4: Implement CLI parsing and output**

Parse only `EXPORT_APPEARANCES`; default to `day`:

```ts
function parseAppearance(value: string, context: CliContext): ExportAppearance {
  if ((EXPORT_APPEARANCES as readonly string[]).includes(value)) return value as ExportAppearance;
  throw new FaFaError("CONFIG_INVALID", context.translate()("export.appearanceError", { appearance: value }));
}
```

Pass appearance to `service.exportArticle`, use it in `exportFilename`, and include it in JSON output.

- [x] **Step 5: Run focused tests and typechecks**

Run:

```sh
pnpm exec vitest run packages/application/src/__tests__/index.test.ts apps/cli/src/__tests__/index.test.ts apps/cli/src/__tests__/i18n.test.ts
pnpm --filter @fafa/application typecheck
pnpm --filter @fafa/cli typecheck
```

- [x] **Step 6: Include application and CLI support in the atomic export feature commit**

Use `feat(export): 支持日间与夜间模式导出` with Chinese `变更` and `验证` sections after
`prek run --all-files`, together with the shared, VS Code and documentation changes.

### Task 3: Add VS Code appearance selection and preview propagation

**Files:**

- Modify: `apps/vscode/src/export.ts`
- Modify: `apps/vscode/src/extension.ts`
- Modify: `apps/vscode/src/preview.ts`
- Modify: `apps/vscode/src/workspace.ts`
- Modify: `apps/vscode/src/i18n.ts`
- Modify: `apps/vscode/src/__tests__/export.test.ts`
- Modify: `apps/vscode/src/__tests__/preview.test.ts`
- Modify: `apps/vscode/src/__tests__/i18n.test.ts`

**Interfaces:**

- Adds: `ExportAppearanceQuickPickItem`.
- Adds: `exportAppearanceQuickPickItems(t)`.
- Changes coordinator result function to `(target, suggestedAppearance?)`.
- Adds dependency:
  `selectAppearance(target, format, suggestedAppearance?)`.
- Changes preview action:
  `exportArticle(target, appearance?: ExportAppearance)`.

- [x] **Step 1: Write failing coordinator and preview-runtime tests**

Add localized quick-pick assertions for stable `day`/`night` IDs. Extend the coordinator test to expect:

```ts
[
  "select-format",
  "select-appearance",
  "select-destination",
  "export",
  "write",
  "success-message",
  "record-success",
];
```

Assert cancellation at appearance selection stops before destination selection. Extend the generated Webview
runtime fixture with an export action button and assert that clicking it after choosing Night posts:

```ts
{ type: "exportArticle", appearance: "night" }
```

- [x] **Step 2: Run VS Code tests and verify RED**

Run:

```sh
pnpm exec vitest run apps/vscode/src/__tests__/export.test.ts apps/vscode/src/__tests__/preview.test.ts apps/vscode/src/__tests__/i18n.test.ts
```

Expected: failures because the coordinator has no appearance stage and the Webview message omits appearance.

- [x] **Step 3: Implement coordinator and extension interaction**

The coordinator selects format, then appearance, then destination. Pass the selected appearance to destination,
export and logging. In `extension.ts`:

- use the suggested preview appearance directly when present;
- otherwise show a localized appearance quick pick;
- pass `{ format, appearance }` to `workspace.exportArticle`;
- generate the default URI with `exportFilename(articleId, format, appearance)`;
- record `appearance` in the output channel JSON.

- [x] **Step 4: Implement preview message propagation**

Change only the export action message:

```js
vscode.postMessage({
  type: action,
  ...(action === "exportArticle" ? { appearance: selectedAppearance } : {}),
});
```

Normalize untrusted Webview input in the host to `night` or `day`; do not persist it outside Webview state.

- [x] **Step 5: Run VS Code tests and verification**

Run:

```sh
pnpm exec vitest run apps/vscode/src/__tests__/export.test.ts apps/vscode/src/__tests__/preview.test.ts apps/vscode/src/__tests__/i18n.test.ts
pnpm --filter fafa-vscode typecheck
task vscode:verify
```

Expected: all pass and packaged VSIX contains no browser binary.

### Task 4: Update rules, skill and bilingual public documentation

**Files:**

- Modify: `AGENTS.md`
- Modify: `skills/fafa/SKILL.md`
- Modify: `apps/docs/docs/reference/cli.md`
- Modify: `apps/docs/i18n/en/docusaurus-plugin-content-docs/current/reference/cli.md`
- Modify: `apps/docs/docs/guide/vscode.md`
- Modify: `apps/docs/i18n/en/docusaurus-plugin-content-docs/current/guide/vscode.md`
- Modify: `apps/vscode/README.md`
- Modify: `scripts/__tests__/documentation.test.ts`

**Interfaces:**

- Documents stable CLI syntax and VS Code preview/context behavior.
- Replaces the old absolute ban on appearance in exports with the explicit one-shot exception.

- [x] **Step 1: Write failing documentation contracts**

Require Chinese/English CLI docs to contain `--appearance night`, `day`, and `night`; require VS Code docs to
state that preview export reuses the current mode while other entries select one. Require the skill command
examples to include one night export.

- [x] **Step 2: Run documentation tests and verify RED**

Run:

```sh
pnpm exec vitest run scripts/__tests__/documentation.test.ts
```

- [x] **Step 3: Update durable rules and docs**

Clarify in `AGENTS.md` that preview state is not implicitly written anywhere, while an explicitly selected
one-shot export appearance is allowed and remains absent from source/config/draft HTML. Document the static
night environment and unchanged article media.

- [x] **Step 4: Run documentation tests and docs build**

Run:

```sh
pnpm exec vitest run scripts/__tests__/documentation.test.ts
pnpm --filter @fafa/docs verify
```

- [x] **Step 5: Include VS Code and documentation support in the atomic export feature commit**

Keep VS Code, documentation and durable-rule changes in the same independently revertible export feature
commit.

### Task 5: Perform real visual and repository verification

**Files:**

- Modify: `docs/superpowers/plans/2026-07-31-export-appearance.md` to mark completed steps.
- Do not commit generated HTML, PDF, PNG, `release/`, `out/`, `.fafa/` or caches.

**Interfaces:**

- Produces real day/night HTML, PDF and PNG only under an empty `/private/tmp` validation directory.

- [x] **Step 1: Build CLI and use the complete repository Markdown fixture**

Run:

```sh
task cli:build
review_root="$(mktemp -d /private/tmp/fafa-export-appearance.XXXXXX)"
node skills/creating-fafa-themes/scripts/prepare-validation-project.mjs --out "$review_root/project"
```

- [x] **Step 2: Export all six format/appearance combinations**

Use the explicit system Chrome path and run:

```sh
node apps/cli/dist/bin.js --project "$review_root/project" export theme-validation.md --format html --appearance day --out "$review_root/day.html"
node apps/cli/dist/bin.js --project "$review_root/project" export theme-validation.md --format html --appearance night --out "$review_root/night.html"
node apps/cli/dist/bin.js --project "$review_root/project" export theme-validation.md --format pdf --appearance day --out "$review_root/day.pdf" --browser-path "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
node apps/cli/dist/bin.js --project "$review_root/project" export theme-validation.md --format pdf --appearance night --out "$review_root/night.pdf" --browser-path "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
node apps/cli/dist/bin.js --project "$review_root/project" export theme-validation.md --format png --appearance day --width 390 --out "$review_root/day.png" --browser-path "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
node apps/cli/dist/bin.js --project "$review_root/project" export theme-validation.md --format png --appearance night --width 390 --out "$review_root/night.png" --browser-path "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
```

- [x] **Step 3: Inspect actual artifacts**

Verify:

- HTML contains the correct stable appearance and no script/source markers.
- PDF page renders successfully in both modes.
- PNG day/night images are 780 physical pixels wide at DPR 2.
- Night output has a deep outer canvas and light content surface.
- Theme colors, code, ordinary images, Mermaid and LaTeX remain unchanged and uninverted.

- [x] **Step 4: Run full repository verification**

Run:

```sh
CI=true pnpm check
CI=true task vscode:verify
CI=true prek run --all-files
git diff --check
git status --short
```

- [x] **Step 5: Re-read design and prepare final plan/doc updates for commit**

Confirm every design requirement maps to implementation and test evidence. Keep generated validation artifacts
outside Git and finish with a clean `main` worktree.
