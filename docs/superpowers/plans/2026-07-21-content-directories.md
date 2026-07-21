# Multi-Content Directories Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the configuration directory the default content root, support multiple recursively scanned content roots, and honor the root `.gitignore` during automatic discovery.

**Architecture:** `@fafa/config` owns normalized `contentDirs`, resolved content roots, containment checks, and one reusable `.gitignore` discovery filter. Application, VS Code, and Electron consume those shared boundaries; Electron adds a focused watcher module that applies the same filter and reloads it when `.gitignore` changes.

**Tech Stack:** Node.js 22, TypeScript, Zod, `ignore` 7.0.6, Vitest, Electron `fs.watch`, pnpm catalog, Oxc, Taskfile.

## Global Constraints

- Project configuration remains `version: 1`; `contentDirs` is optional and normalizes to `["."]`.
- The legacy `contentDir` field is invalid and receives no compatibility or migration path.
- Content roots are project-relative existing directories; duplicates, nested roots, absolute paths, and project escapes are invalid.
- Automatic Markdown discovery is recursive and honors only the root `.gitignore`; explicit Markdown and asset paths remain allowed.
- CLI, desktop, and VS Code must reuse `packages/application` and `packages/config` rather than reimplementing content boundaries.
- Keep Markdown and local assets authoritative; do not change front matter, rendering, media, or WeChat draft behavior.
- Dependencies use the pnpm catalog, internal dependencies use `workspace:*`, and generated `out/`, `release/`, `.fafa/`, and caches are never committed.
- Implementation follows red-green-refactor, runs `pnpm check`, `prek run --all-files`, `task desktop:verify`, and `task vscode:verify`, then creates Chinese Conventional Commits with complete bodies.

---

### Task 1: Normalize and validate shared content roots

**Files:**

- Modify: `pnpm-workspace.yaml`
- Modify: `pnpm-lock.yaml`
- Modify: `packages/config/package.json`
- Modify: `packages/config/src/index.ts`
- Test: `packages/config/src/index.test.ts`

**Interfaces:**

- Consumes: `fafa.config.yaml`, project-relative directory values, root `.gitignore` text.
- Produces: `ProjectConfig.contentDirs: string[]`, `LoadedProject.contentRoots: string[]`, `isInsideContentDirectories(project, candidate): boolean`, and `createContentDiscoveryFilter(projectRoot): Promise<ContentDiscoveryFilter>` where `ContentDiscoveryFilter.ignores(inputPath, directory?)` accepts project-relative portable paths.

- [ ] **Step 1: Add failing configuration and discovery tests**

Add tests that create projects without `contentDirs`, with two explicit roots, and with invalid roots. The core success case must prove recursive discovery, `.gitignore` file/directory/negation behavior, stable project-relative paths, and explicit resolution of an ignored Markdown file:

```ts
it("defaults content directories to the configuration directory", async () => {
  const root = await mkdtemp(join(tmpdir(), "fafa-config-default-root-"));
  await writeFile(join(root, "fafa.config.yaml"), "version: 1\n");
  const project = await loadProject(root);
  expect(project.config.contentDirs).toEqual(["."]);
  expect(project.contentRoots).toEqual([root]);
});

it("recursively discovers multiple roots using the root gitignore", async () => {
  const root = await mkdtemp(join(tmpdir(), "fafa-config-multi-root-"));
  await mkdir(join(root, "articles", "nested"), { recursive: true });
  await mkdir(join(root, "notes", "private"), { recursive: true });
  await writeFile(join(root, "fafa.config.yaml"), "version: 1\ncontentDirs:\n  - articles\n  - notes\n");
  await writeFile(join(root, ".gitignore"), "notes/private/\n*.draft.md\n!important.draft.md\n");
  await writeFile(join(root, "articles", "nested", "published.md"), "---\ntitle: Published\n---\n");
  await writeFile(join(root, "articles", "ignored.draft.md"), "---\ntitle: Ignored\n---\n");
  await writeFile(join(root, "articles", "important.draft.md"), "---\ntitle: Important\n---\n");
  await writeFile(join(root, "notes", "private", "secret.md"), "---\ntitle: Secret\n---\n");

  const project = await loadProject(root);
  await expect(discoverArticles(project)).resolves.toMatchObject([
    { inputPath: "articles/important.draft.md" },
    { inputPath: "articles/nested/published.md" },
  ]);
  await expect(resolveArticleSource(project, "articles/ignored.draft.md")).resolves.toMatchObject({
    inputPath: "articles/ignored.draft.md",
  });
});
```

Add table cases for invalid structures and paths:

```ts
it.each([
  ["legacy field", "version: 1\ncontentDir: content\n"],
  ["empty array", "version: 1\ncontentDirs: []\n"],
  ["absolute path", "version: 1\ncontentDirs: [/tmp]\n"],
  ["project escape", "version: 1\ncontentDirs: [../outside]\n"],
  ["missing directory", "version: 1\ncontentDirs: [missing]\n"],
  ["duplicate directory", "version: 1\ncontentDirs: [notes, ./notes]\n"],
  ["nested directories", "version: 1\ncontentDirs: [notes, notes/public]\n"],
])("rejects %s", async (_label, yaml) => {
  const root = await mkdtemp(join(tmpdir(), "fafa-config-invalid-root-"));
  await mkdir(join(root, "notes", "public"), { recursive: true });
  await writeFile(join(root, "fafa.config.yaml"), yaml);
  await expect(loadProject(root)).rejects.toMatchObject({ code: "CONFIG_INVALID" });
});

it("rejects a file configured as a content directory", async () => {
  const root = await mkdtemp(join(tmpdir(), "fafa-config-file-root-"));
  await writeFile(join(root, "article.md"), "# Not a directory\n");
  await writeFile(join(root, "fafa.config.yaml"), "version: 1\ncontentDirs: [article.md]\n");
  await expect(loadProject(root)).rejects.toMatchObject({ code: "CONFIG_INVALID" });
});
```

- [ ] **Step 2: Run the config tests and verify RED**

Run:

```bash
CI=true pnpm_config_pm_on_fail=ignore pnpm exec vitest run packages/config/src/index.test.ts
```

Expected: FAIL because `contentDirs`, `contentRoots`, multi-root discovery, and `.gitignore` filtering do not exist.

- [ ] **Step 3: Add the standards-compatible ignore dependency**

Declare `ignore: 7.0.6` in `pnpm-workspace.yaml`, add `"ignore": "catalog:"` to `packages/config/package.json`, and update the lockfile with:

```bash
CI=true pnpm add --filter @fafa/config ignore@7.0.6 --save-catalog
```

- [ ] **Step 4: Implement normalized content roots and the shared discovery filter**

Change the strict schema and loaded project shape:

```ts
const projectConfigSchema = z
  .object({
    version: z.literal(1),
    contentDirs: z.array(z.string().min(1)).min(1).default(["."]),
    defaults: z
      .object({
        theme: z.string().min(1).default("default"),
        codeTheme: z.string().min(1).default("github-light"),
        imageCaption: z.enum(IMAGE_CAPTION_MODES).default("none"),
        author: z.string().min(1).optional(),
      })
      .default({ theme: "default", codeTheme: "github-light", imageCaption: "none" }),
  })
  .strict();

export interface LoadedProject {
  root: string;
  configPath: string;
  config: ProjectConfig;
  contentRoots: string[];
}

export interface ContentDiscoveryFilter {
  ignores(inputPath: string, directory?: boolean): boolean;
}
```

Resolve every directory relative to `root`, reject absolute inputs, escapes, missing/non-directory paths, equal paths, and ancestor/descendant pairs. `loadProject` and `createProject` must return the validated `contentRoots`. `createProject` writes the normalized defaults but omits `contentDirs`, and no longer creates a `content/` directory or treats Obsidian specially.

Create `createContentDiscoveryFilter(projectRoot)` using `ignore().add(rootGitignoreText)`. Normalize candidate paths with `relative(projectRoot, candidate).split(sep).join("/")`; append `/` for directories. Apply hidden-segment and generated-directory exclusions before the Git rules. Treat a missing root `.gitignore` as an empty rule set and rethrow other read failures.

Export `isInsideContentDirectories(project, candidate)` using `project.contentRoots`. Refactor `discoverArticles` to walk every content root recursively, skip entries through the shared filter, and retain stable sorting. Refactor `resolveArticleSource` to use only the content-root containment check and deliberately not consult `.gitignore`.

- [ ] **Step 5: Run the config tests and typecheck and verify GREEN**

Run:

```bash
CI=true pnpm_config_pm_on_fail=ignore pnpm exec vitest run packages/config/src/index.test.ts
CI=true pnpm_config_pm_on_fail=ignore pnpm --filter @fafa/config typecheck
```

Expected: all config tests pass and the package typecheck exits 0.

### Task 2: Reuse multi-root discovery in desktop and VS Code

**Files:**

- Create: `apps/desktop/src/main/content-watcher.ts`
- Create: `apps/desktop/src/main/content-watcher.test.ts`
- Modify: `apps/desktop/src/main/content-library.ts`
- Test: `apps/desktop/src/main/content-library.test.ts`
- Modify: `apps/desktop/src/main/index.ts`
- Modify: `apps/desktop/src/shared.ts`
- Modify: `apps/desktop/src/renderer/src/components/content-tree.tsx`
- Modify: `apps/vscode/src/model.ts`
- Modify: `apps/vscode/src/workspace.ts`

**Interfaces:**

- Consumes: `LoadedProject.contentRoots`, `ProjectConfig.contentDirs`, `createContentDiscoveryFilter`, and `isInsideContentDirectories` from Task 1.
- Produces: desktop and VS Code snapshots with `contentDirs: string[]`; `watchContentProject(project, onChange, watchFactory?): Promise<ContentProjectWatcher>` with `close(): void`.

- [ ] **Step 1: Add failing desktop multi-root and ignore tests**

Update the desktop fixture to write explicit `contentDirs: [articles, notes]`. Assert that automatic listing includes both roots, preserves project-relative prefixes, and excludes `.gitignore` matches while explicit read/save remains allowed:

```ts
it("lists multiple content roots and honors gitignore without blocking explicit reads", async () => {
  const { project, root } = await fixture();
  await writeFile(join(root, ".gitignore"), "notes/private.md\n");
  const documents = await listContentDocuments(project, new Set(["articles/hello.md"]));
  expect(documents.map(({ path }) => path)).toEqual(["articles/hello.md", "notes/follow.md"]);
  await expect(readContentDocument(project, "notes/private.md")).resolves.toMatchObject({
    path: "notes/private.md",
  });
});
```

Add watcher tests with an injected fake watch factory. Assert one recursive watcher per content root plus one project-root `.gitignore` watcher, ignored events do not call `onChange`, ordinary Markdown events do, `.gitignore` changes reload rules and call `onChange`, and `close()` closes every watcher:

```ts
async function watcherFixture(): Promise<{ root: string; project: LoadedProject }> {
  const root = await mkdtemp(join(tmpdir(), "fafa-content-watcher-"));
  await mkdir(join(root, "articles"), { recursive: true });
  await mkdir(join(root, "notes"), { recursive: true });
  await writeFile(join(root, "fafa.config.yaml"), "version: 1\ncontentDirs:\n  - articles\n  - notes\n");
  return { root, project: await loadProject(root) };
}

it("watches all roots, filters ignored events, reloads gitignore, and closes", async () => {
  const { project, root } = await watcherFixture();
  await writeFile(join(root, ".gitignore"), "articles/ignored.md\n");
  const listeners = new Map<string, Parameters<ContentWatchFactory>[2]>();
  const closed: string[] = [];
  const onChange = vi.fn();
  const watchFactory: ContentWatchFactory = (path, _options, listener) => {
    listeners.set(path, listener);
    return { close: () => closed.push(path) };
  };

  const watcher = await watchContentProject(project, onChange, watchFactory);
  expect([...listeners.keys()]).toEqual([root, join(root, "articles"), join(root, "notes")]);
  listeners.get(join(root, "articles"))?.("change", "ignored.md");
  expect(onChange).not.toHaveBeenCalled();
  listeners.get(join(root, "articles"))?.("change", "visible.md");
  expect(onChange).toHaveBeenCalledTimes(1);

  await writeFile(join(root, ".gitignore"), "articles/new-ignore.md\n");
  listeners.get(root)?.("change", ".gitignore");
  await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
  listeners.get(join(root, "articles"))?.("change", "new-ignore.md");
  expect(onChange).toHaveBeenCalledTimes(2);

  watcher.close();
  expect(closed).toEqual([root, join(root, "articles"), join(root, "notes")]);
});
```

- [ ] **Step 2: Run desktop tests and verify RED**

Run:

```bash
CI=true pnpm_config_pm_on_fail=ignore pnpm exec vitest run apps/desktop/src/main/content-library.test.ts apps/desktop/src/main/content-watcher.test.ts
```

Expected: FAIL because the content library still uses one `contentDir` and the watcher module does not exist.

- [ ] **Step 3: Implement the desktop content library and watcher**

Refactor `listContentDocuments` to load one shared discovery filter and walk every `project.contentRoots` entry. Replace its private containment check with `isInsideContentDirectories`; explicit `readContentDocument` and `saveContentDocument` do not consult the discovery filter.

Implement the watcher boundary:

```ts
export interface ContentProjectWatcher {
  close(): void;
}

export type ContentWatchFactory = (
  path: string,
  options: { recursive: boolean },
  listener: (event: string, filename: string | Buffer | null) => void,
) => { close(): void };

export async function watchContentProject(
  project: LoadedProject,
  onChange: () => void,
  watchFactory: ContentWatchFactory = watch as ContentWatchFactory,
): Promise<ContentProjectWatcher>;
```

Keep a mutable discovery filter. Watch the project root non-recursively for `.gitignore` creation/change/removal; reload the filter and notify once. Watch every content root recursively; convert each event filename to a project-relative portable path, skip `.gitignore` duplicates and ignored file/directory forms, and notify for other events. The returned `close()` closes all watchers.

In `main/index.ts`, replace the single `FSWatcher` with `ContentProjectWatcher`, await watcher creation during project open, and close the previous/all final watchers. Snapshot `contentDirs` instead of `contentDir`.

- [ ] **Step 4: Update desktop and VS Code snapshot types and tree paths**

Change both snapshot interfaces to:

```ts
contentDirs: string[];
```

VS Code populates `service.project.config.contentDirs`. The desktop content tree stops stripping a single prefix and builds each entry directly from `document.path`:

```ts
const path = `${rootPath}/${document.path.replaceAll("\\", "/")}`;
```

- [ ] **Step 5: Run affected tests and typechecks and verify GREEN**

Run:

```bash
CI=true pnpm_config_pm_on_fail=ignore pnpm exec vitest run packages/config/src/index.test.ts apps/desktop/src/main/content-library.test.ts apps/desktop/src/main/content-watcher.test.ts apps/vscode/src/model.test.ts
CI=true pnpm_config_pm_on_fail=ignore pnpm --filter @fafa/desktop typecheck
CI=true pnpm_config_pm_on_fail=ignore pnpm --filter @fafa/vscode typecheck
```

Expected: all selected tests pass and both application typechecks exit 0.

### Task 3: Migrate fixtures, examples, documentation, and durable rules

**Files:**

- Modify: `apps/cli/src/index.test.ts`
- Modify: `packages/application/src/index.test.ts`
- Modify: `README.md`
- Modify: `examples/getting-started/fafa.config.yaml`
- Modify: `examples/obsidian-vault/fafa.config.yaml`
- Modify: `skills/fafa/SKILL.md`
- Modify: `AGENTS.md`

**Interfaces:**

- Consumes: the finalized `contentDirs` configuration and discovery semantics from Tasks 1–2.
- Produces: repository fixtures and user guidance with no legacy `contentDir` references.

- [ ] **Step 1: Update integration fixtures and assert default-root initialization**

Change CLI and application fixtures so `fafa init` works without a generated `content/` directory. Tests may still create `content/...` because the default root recursively includes it, but initialization must assert the written config omits both `contentDir` and `contentDirs`, while loaded configuration exposes `contentDirs: ["."]`.

Add a CLI `articles` assertion that creates publishable Markdown in two explicitly configured roots and verifies both project-relative paths are returned in stable order.

```ts
it("lists publishable Markdown from multiple recursive content roots", async () => {
  const root = await mkdtemp(join(tmpdir(), "fafa-cli-multi-root-"));
  temporaryDirectories.push(root);
  await mkdir(join(root, "articles", "nested"), { recursive: true });
  await mkdir(join(root, "notes"), { recursive: true });
  await writeFile(join(root, "fafa.config.yaml"), "version: 1\ncontentDirs:\n  - articles\n  - notes\n");
  await writeFile(join(root, "articles", "nested", "a.md"), "---\ntitle: A\n---\n");
  await writeFile(join(root, "notes", "b.md"), "---\ntitle: B\n---\n");
  const command = capture();
  expect(await runCli([process.execPath, "fafa", "--project", root, "--json", "articles"], command.io)).toBe(
    0,
  );
  expect(JSON.parse(command.stdout.join("")).data.articles.map(({ path }: { path: string }) => path)).toEqual(
    ["articles/nested/a.md", "notes/b.md"],
  );
});
```

- [ ] **Step 2: Run integration tests and verify GREEN**

Run:

```bash
CI=true pnpm_config_pm_on_fail=ignore pnpm exec vitest run apps/cli/src/index.test.ts packages/application/src/index.test.ts
```

Expected: all CLI and application tests pass.

- [ ] **Step 3: Update examples, README, Skill, and AGENTS**

Use this documented configuration:

```yaml
version: 1
contentDirs:
  - content
defaults:
  theme: default
```

Explain that omitting `contentDirs` uses the configuration directory, each listed directory is recursively scanned, and the root `.gitignore` filters automatic discovery only. Remove the Obsidian-specific `contentDir: .` behavior and show omission instead.

Add this durable `AGENTS.md` rule in the architecture section:

```text
- 内容目录由共享配置层的 `contentDirs` 定义；字段缺失时默认使用 `fafa.config.yaml` 所在目录。所有内容目录递归发现 Markdown，并统一遵循根目录 `.gitignore` 过滤自动发现；显式文章和素材路径不受忽略规则阻止。各入口不得自行实现目录边界或忽略规则。
```

- [ ] **Step 4: Confirm no legacy runtime references remain**

Run:

```bash
rg -n "contentDir\\b" packages apps README.md examples skills AGENTS.md
```

Expected: only intentional documentation explaining that legacy `contentDir` is invalid; no runtime or fixture property remains.

### Task 4: Full verification and one reversible feature commit

**Files:**

- Verify all files modified in Tasks 1–3.

**Interfaces:**

- Consumes: complete feature implementation and documentation.
- Produces: verified repository state and one Conventional Commit containing the cohesive breaking configuration change.

- [ ] **Step 1: Format and run the complete repository check**

Run:

```bash
./node_modules/.bin/oxfmt --write .
CI=true pnpm_config_pm_on_fail=ignore pnpm check
```

Expected: catalog, formatting, lint, all typechecks, all non-remote tests, and all builds pass.

- [ ] **Step 2: Run repository hooks and both release verifiers**

Run:

```bash
PREK_HOME=/private/tmp/fafa-prek-cache CI=true pnpm_config_pm_on_fail=ignore prek run --all-files
CI=true pnpm_config_pm_on_fail=ignore task desktop:verify
CI=true pnpm_config_pm_on_fail=ignore task vscode:verify
```

Expected: all hooks pass; packaged desktop and VSIX verification confirm the shared multi-directory discovery code is bundled.

- [ ] **Step 3: Inspect the final diff and generated-file boundary**

Run:

```bash
git diff --check
git status --short
git diff --stat
```

Expected: only source, tests, dependency metadata, examples, Skill, AGENTS, and documentation are modified. No `out/`, `release/`, `.fafa/`, or cache path is staged.

- [ ] **Step 4: Create the feature commit**

Stage the exact reviewed files and commit:

```text
feat(config)!: 支持多内容目录与 Git 忽略规则

变更：
- 将可选 contentDirs 作为唯一内容目录配置，缺失时默认使用配置文件所在目录，并拒绝旧 contentDir、越界、重复或嵌套目录。
- 从多个内容根递归发现 Markdown，自动发现和桌面刷新遵循根目录 .gitignore，显式文章与素材仍允许处理。
- 统一 CLI、桌面、VS Code、示例、Skill 和长期开发规则，并为多目录、忽略规则和观察器补齐测试。

验证：
- pnpm check：通过。
- PREK_HOME=/private/tmp/fafa-prek-cache prek run --all-files：通过。
- task desktop:verify：通过。
- task vscode:verify：通过。

BREAKING CHANGE: 项目配置不再接受 contentDir；需要删除该字段或改为 contentDirs 数组。
```

- [ ] **Step 5: Verify the commit and clean worktree**

Run:

```bash
git status --short
git log -1 --format='%H%n%s%n%b'
```

Expected: worktree is clean and the commit includes the required Chinese body plus `BREAKING CHANGE:` footer.
