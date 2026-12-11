import { mkdir, mkdtemp, readFile, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createProject,
  discoverArticles,
  getFaFaHome,
  loadProject,
  loadProjectAtRoot,
  loadUserConfig,
  parseArticleMetadata,
  resolveArticleSource,
  resolveInsideProject,
  resolveWechatCredential,
  saveUserConfig,
  setProjectDefaultCodeTheme,
  setProjectDefaultImageCaption,
  setProjectDefaultTheme,
  toPublicUserConfig,
  updateProjectDefaults,
  upsertAccount,
} from "../index";

describe("project configuration", () => {
  it("creates and reloads a project", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-config-"));
    const created = await createProject(root);
    const loaded = await loadProject(root);
    expect(loaded.config).toEqual(created.config);
    expect(loaded.config.contentDirs).toEqual(["."]);
    expect(loaded.contentRoots).toEqual([root]);
    const projectConfig = await readFile(join(root, "fafa.config.yaml"), "utf8");
    expect(projectConfig).not.toContain("contentDir");
    expect(projectConfig).toContain("codeTheme: github-light");
    expect(projectConfig).toContain("imageCaption: none");
    expect(projectConfig).not.toContain("state");
  });

  it("does not expose internal state storage as project configuration", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-config-state-"));
    await writeFile(
      join(root, "fafa.config.yaml"),
      "version: 1\ndefaults:\n  theme: default\nstateFile: custom.json\n",
    );

    await expect(loadProject(root)).rejects.toThrow("Invalid fafa.config.yaml");
  });

  it("updates the project default theme without exposing runtime state", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-config-theme-"));
    await createProject(root);

    const updated = await setProjectDefaultTheme(root, "themes/brand.css");

    expect(updated.config.defaults.theme).toBe("themes/brand.css");
    expect(await readFile(join(root, "fafa.config.yaml"), "utf8")).toContain("theme: themes/brand.css");
  });

  it("updates the project default Shiki code theme", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-config-code-theme-"));
    await createProject(root);

    const updated = await setProjectDefaultCodeTheme(root, "github-dark");

    expect(updated.config.defaults.codeTheme).toBe("github-dark");
    expect(await readFile(join(root, "fafa.config.yaml"), "utf8")).toContain("codeTheme: github-dark");
  });

  it("updates the project default image caption mode", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-config-image-caption-"));
    await createProject(root);

    const updated = await setProjectDefaultImageCaption(root, "alt-first");

    expect(updated.config.defaults.imageCaption).toBe("alt-first");
    expect(await readFile(join(root, "fafa.config.yaml"), "utf8")).toContain("imageCaption: alt-first");
  });

  it("uses the configuration directory as the default content root", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-vault-"));
    await mkdir(join(root, ".obsidian"));
    const project = await createProject(root);
    await writeFile(join(root, "普通笔记.md"), "# 不发布\n");
    await writeFile(join(root, "公众号文章.md"), "---\nid: vault-post\ntitle: 公众号文章\n---\n# 正文\n");
    expect(project.config.contentDirs).toEqual(["."]);
    await expect(discoverArticles(project)).resolves.toMatchObject([
      { inputPath: "公众号文章.md", sourcePath: join(root, "公众号文章.md") },
    ]);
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

  it("rejects paths outside the project", () => {
    expect(() => resolveInsideProject("/tmp/project", "../secret")).toThrow("escapes project root");
  });

  it("loads account-independent article metadata from front matter", () => {
    expect(
      parseArticleMetadata(
        {
          title: "公众号文章",
          author: "FaFa",
          tags: ["wechat"],
          codeTheme: "nord",
          imageCaption: "title-first",
          comments: { open: true, fansOnly: false },
        },
        "/vault/公众号文章.md",
      ),
    ).toEqual({
      title: "公众号文章",
      author: "FaFa",
      codeTheme: "nord",
      imageCaption: "title-first",
      comments: { open: true, fansOnly: false },
    });
  });

  it("loads and preserves project miniprogram aliases", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-config-miniprograms-"));
    await writeFile(
      join(root, "fafa.config.yaml"),
      [
        "version: 1",
        "miniprograms:",
        "  shop:",
        "    appId: wx1234567890abcdef",
        "    nickname: 示例商店",
        "    path: pages/index/index",
        "    fallbackUrl: https://example.com/shop",
        "    serviceType: 0",
        "",
      ].join("\n"),
    );

    const loaded = await loadProject(root);
    expect(loaded.config.miniprograms).toEqual({
      shop: {
        appId: "wx1234567890abcdef",
        nickname: "示例商店",
        path: "pages/index/index",
        fallbackUrl: "https://example.com/shop",
        serviceType: 0,
      },
    });

    const updated = await setProjectDefaultTheme(root, "warm");
    expect(updated.config.miniprograms).toEqual(loaded.config.miniprograms);
    const reloaded = await loadProject(root);
    expect(reloaded.config.miniprograms).toEqual(loaded.config.miniprograms);
  });

  it.each([
    ["invalid appId", "version: 1\nminiprograms:\n  shop:\n    appId: bad-id\n"],
    ["invalid alias", "version: 1\nminiprograms:\n  'bad alias':\n    appId: wx1234567890abcdef\n"],
    [
      "non-https fallbackUrl",
      "version: 1\nminiprograms:\n  shop:\n    appId: wx1234567890abcdef\n    fallbackUrl: http://example.com\n",
    ],
    [
      "invalid serviceType",
      "version: 1\nminiprograms:\n  shop:\n    appId: wx1234567890abcdef\n    serviceType: 3\n",
    ],
  ])("rejects invalid miniprogram config (%s)", async (_label, yaml) => {
    const root = await mkdtemp(join(tmpdir(), "fafa-config-invalid-mp-"));
    await writeFile(join(root, "fafa.config.yaml"), yaml);
    await expect(loadProject(root)).rejects.toMatchObject({ code: "CONFIG_INVALID" });
  });

  it("rejects account-specific fields in article metadata", () => {
    expect(() =>
      parseArticleMetadata({ title: "公众号文章", account: "main" }, "/vault/公众号文章.md"),
    ).toThrow("must not depend on an account");
  });

  it("rejects whitespace-only article titles", () => {
    expect(() => parseArticleMetadata({ title: "   " }, "/vault/blank.md")).toThrow(
      "Invalid article metadata",
    );
  });

  it("enforces exact-root loading without walking up to a parent project", async () => {
    const parent = await mkdtemp(join(tmpdir(), "fafa-parent-project-"));
    const child = join(parent, "child-library");
    await createProject(parent);
    await mkdir(child, { recursive: true });

    await expect(loadProject(child)).resolves.toMatchObject({ root: parent });
    await expect(loadProjectAtRoot(child)).rejects.toMatchObject({ code: "PROJECT_NOT_FOUND" });
  });

  it("skips malformed markdown front matter during discovery and supports uppercase .MD", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-resilient-discovery-"));
    await createProject(root);
    await writeFile(join(root, "good.MD"), "---\ntitle: Good Article\n---\n# Body\n");
    await writeFile(join(root, "broken.md"), "---\ntitle: [unterminated\n---\n# Broken\n");

    const project = await loadProjectAtRoot(root);
    const articles = await discoverArticles(project);
    expect(articles).toMatchObject([{ inputPath: "good.MD" }]);
  });

  it("updates multiple project defaults atomically", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-atomic-defaults-"));
    await createProject(root);
    const updated = await updateProjectDefaults(
      root,
      { theme: "warm", codeTheme: "nord", imageCaption: "title-first" },
      { exactRoot: true },
    );
    expect(updated.config.defaults).toMatchObject({
      theme: "warm",
      codeTheme: "nord",
      imageCaption: "title-first",
    });
  });

  it("rejects symlinks escaping project root in contentDirs and resolveArticleSource", async () => {
    if (process.platform === "win32") return;
    const root = await mkdtemp(join(tmpdir(), "fafa-symlink-project-"));
    const outside = await mkdtemp(join(tmpdir(), "fafa-symlink-outside-"));
    await writeFile(join(outside, "secret.md"), "---\ntitle: Secret\n---\n# Secret\n");
    await createProject(root);
    await symlink(join(outside, "secret.md"), join(root, "escaped.md"));

    const project = await loadProjectAtRoot(root);
    await expect(resolveArticleSource(project, "escaped.md")).rejects.toMatchObject({
      code: "CONFIG_INVALID",
    });

    await symlink(outside, join(root, "linked-dir"));
    await writeFile(join(root, "fafa.config.yaml"), "version: 1\ncontentDirs:\n  - linked-dir\n");
    await expect(loadProjectAtRoot(root)).rejects.toMatchObject({ code: "CONFIG_INVALID" });
  });
});

describe("user configuration", () => {
  it("round trips without credentials", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-home-"));
    await saveUserConfig({ version: 1, accounts: [] }, home);
    expect(await loadUserConfig(home)).toEqual({ version: 1, accounts: [] });
  });

  it("honors an explicit fafa home", () => {
    expect(getFaFaHome({ FAFA_HOME: "/tmp/fafa-explicit" })).toBe("/tmp/fafa-explicit");
  });

  it("stores credentials in the user config while public views redact the AppSecret", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-credentials-"));
    const config = await upsertAccount(
      {
        id: "main",
        platform: "wechat",
        name: "主账号",
        appId: "wx-test",
        appSecret: "secret",
        test: true,
      },
      home,
    );

    await expect(resolveWechatCredential("main", home)).resolves.toEqual({
      appId: "wx-test",
      appSecret: "secret",
    });
    expect(toPublicUserConfig(config).accounts[0]).not.toHaveProperty("appSecret");
    expect(await readFile(join(home, "config.json"), "utf8")).toContain('"appSecret": "secret"');
    expect((await stat(join(home, "config.json"))).mode & 0o077).toBe(0);
  });

  it("requires a new AppSecret when rebinding an account alias to a different AppID", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-rebind-"));
    await upsertAccount(
      {
        id: "main",
        platform: "wechat",
        name: "主账号",
        appId: "wx-old",
        appSecret: "old-secret",
        test: false,
      },
      home,
    );

    // Updating display name with the same AppID keeps the existing secret.
    await upsertAccount(
      {
        id: "main",
        platform: "wechat",
        name: "主账号改名",
        appId: "wx-old",
        test: false,
      },
      home,
    );
    await expect(resolveWechatCredential("main", home)).resolves.toEqual({
      appId: "wx-old",
      appSecret: "old-secret",
    });

    // Changing AppID without supplying a new AppSecret must fail.
    await expect(
      upsertAccount(
        {
          id: "main",
          platform: "wechat",
          name: "换绑账号",
          appId: "wx-new",
          test: false,
        },
        home,
      ),
    ).rejects.toMatchObject({ code: "CREDENTIAL_MISSING" });
  });

  it("serializes concurrent account updates without losing entries", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-concurrent-accounts-"));
    await Promise.all([
      upsertAccount(
        { id: "acc-1", platform: "wechat", name: "One", appId: "wx-1", appSecret: "s1", test: true },
        home,
      ),
      upsertAccount(
        { id: "acc-2", platform: "wechat", name: "Two", appId: "wx-2", appSecret: "s2", test: true },
        home,
      ),
      upsertAccount(
        { id: "acc-3", platform: "wechat", name: "Three", appId: "wx-3", appSecret: "s3", test: true },
        home,
      ),
    ]);
    const config = await loadUserConfig(home);
    expect(config.accounts.map((account) => account.id)).toEqual(["acc-1", "acc-2", "acc-3"]);
  });
});
