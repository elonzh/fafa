import { access, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), "utf8");
}

const documentationPages = [
  "guide/getting-started.md",
  "guide/installation.md",
  "guide/content-library.md",
  "guide/markdown.md",
  "guide/obsidian.md",
  "guide/desktop.md",
  "guide/vscode.md",
  "reference/configuration.md",
  "reference/frontmatter.md",
  "reference/cli.md",
  "reference/themes.md",
  "reference/troubleshooting.md",
  "maintainers/releasing.md",
];

describe("documentation site", () => {
  it("is an isolated private workspace with a complete local workflow", async () => {
    const manifest = JSON.parse(await readRepositoryFile("apps/docs/package.json")) as {
      private?: boolean;
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
    };

    expect(manifest.private).toBe(true);
    expect(manifest.scripts).toMatchObject({
      dev: "vitepress dev",
      build: "vitepress build",
      preview: "vitepress preview",
      typecheck: "tsc --noEmit",
      verify: "node scripts/verify.mjs",
    });
    expect(manifest.dependencies).toMatchObject({ vitepress: "catalog:", vue: "catalog:" });
  });

  it("configures bilingual navigation, local search and a Pages-aware base", async () => {
    const config = await readRepositoryFile("apps/docs/.vitepress/config.ts");

    for (const marker of [
      'process.env.FAFA_DOCS_BASE ?? "/"',
      'lang: "zh-CN"',
      'link: "/en/"',
      'lang: "en"',
      'provider: "local"',
      "cleanUrls: true",
      "lastUpdated: true",
      "sitemap:",
      "editLink:",
    ]) {
      expect(config, `VitePress 配置缺少 ${marker}`).toContain(marker);
    }
  });

  it("contains the public shell without exposing internal engineering records", async () => {
    await Promise.all(
      [
        "apps/docs/index.md",
        "apps/docs/en/index.md",
        "apps/docs/.vitepress/theme/index.ts",
        "apps/docs/.vitepress/theme/custom.css",
        "apps/docs/public/fafa.svg",
      ].map((path) => access(join(repositoryRoot, path))),
    );

    const docsManifest = await readRepositoryFile("apps/docs/package.json");
    for (const internalDirectory of [
      "docs/adr",
      "docs/discovery",
      "docs/implementation",
      "docs/superpowers",
    ]) {
      expect(docsManifest).not.toContain(internalDirectory);
    }
  });

  it("publishes the same complete information architecture in Chinese and English", async () => {
    await Promise.all(
      documentationPages.flatMap((path) => [
        access(join(repositoryRoot, "apps/docs", path)),
        access(join(repositoryRoot, "apps/docs/en", path)),
      ]),
    );

    const config = await readRepositoryFile("apps/docs/.vitepress/config.ts");
    for (const path of documentationPages) {
      const route = `/${path.replace(/\.md$/, "")}`;
      expect(config, `中文导航缺少 ${route}`).toContain(route);
      expect(config, `英文导航缺少 /en${route}`).toContain(`/en${route}`);
    }
  });

  it("documents implemented authoring capabilities and safety boundaries", async () => {
    const chinese = await Promise.all(
      documentationPages.map((path) => readRepositoryFile(join("apps/docs", path))),
    ).then((pages) => pages.join("\n"));
    const english = await Promise.all(
      documentationPages.map((path) => readRepositoryFile(join("apps/docs/en", path))),
    ).then((pages) => pages.join("\n"));

    for (const marker of [
      "contentDirs",
      ".gitignore",
      "front matter",
      "Obsidian",
      "Shiki",
      "Mermaid",
      "LaTeX",
      "imageCaption",
      "draft push",
      "预检",
      "明确确认",
      "草稿箱",
      "VSCE_PAT",
      "CSC_LINK",
      "SHA256SUMS",
    ]) {
      expect(chinese, `中文文档缺少 ${marker}`).toContain(marker);
    }
    for (const marker of [
      "contentDirs",
      ".gitignore",
      "front matter",
      "Obsidian",
      "Shiki",
      "Mermaid",
      "LaTeX",
      "imageCaption",
      "draft push",
      "preflight",
      "explicit confirmation",
      "draft box",
      "VSCE_PAT",
      "CSC_LINK",
      "SHA256SUMS",
    ]) {
      expect(english, `英文文档缺少 ${marker}`).toContain(marker);
    }

    expect(chinese).toContain("省略 `contentDirs` 时");
    expect(chinese).toContain("显式指定");
    expect(chinese).not.toMatch(/自动正式发布|自动发布公众号文章/);
    expect(english).not.toMatch(/automatically publish(?:es)? (?:a |the )?WeChat article/i);
  });
});
