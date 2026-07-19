import { mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createProject,
  discoverArticles,
  getFaFaHome,
  loadProject,
  loadUserConfig,
  parseArticleMetadata,
  resolveInsideProject,
  resolveWechatCredential,
  saveUserConfig,
  setProjectDefaultCodeTheme,
  setProjectDefaultImageCaption,
  setProjectDefaultTheme,
  toPublicUserConfig,
  upsertAccount,
} from "./index";

describe("project configuration", () => {
  it("creates and reloads a project", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-config-"));
    const created = await createProject(root);
    const loaded = await loadProject(root);
    expect(loaded.config).toEqual(created.config);
    const projectConfig = await readFile(join(root, "fafa.config.yaml"), "utf8");
    expect(projectConfig).toContain("contentDir: content");
    expect(projectConfig).toContain("codeTheme: github-light");
    expect(projectConfig).toContain("imageCaption: none");
    expect(projectConfig).not.toContain("state");
  });

  it("does not expose internal state storage as project configuration", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-config-state-"));
    await writeFile(
      join(root, "fafa.config.yaml"),
      "version: 1\ncontentDir: content\ndefaults:\n  theme: default\nstateFile: custom.json\n",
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

  it("uses an existing Obsidian vault as the content root and discovers publishable notes", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-vault-"));
    await mkdir(join(root, ".obsidian"));
    const project = await createProject(root);
    await writeFile(join(root, "普通笔记.md"), "# 不发布\n");
    await writeFile(join(root, "公众号文章.md"), "---\nid: vault-post\ntitle: 公众号文章\n---\n# 正文\n");
    expect(project.config.contentDir).toBe(".");
    await expect(discoverArticles(project)).resolves.toMatchObject([
      { inputPath: "公众号文章.md", sourcePath: join(root, "公众号文章.md") },
    ]);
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

  it("rejects account-specific fields in article metadata", () => {
    expect(() =>
      parseArticleMetadata({ title: "公众号文章", account: "main" }, "/vault/公众号文章.md"),
    ).toThrow("must not depend on an account");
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
});
