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
      type?: string;
    };

    expect(manifest.private).toBe(true);
    expect(manifest.type).toBeUndefined();
    expect(manifest.scripts).toMatchObject({
      dev: "docusaurus start",
      build: "docusaurus build",
      preview: "docusaurus serve",
      typecheck: "tsc --noEmit",
      verify: "node scripts/verify.mjs",
    });
    expect(manifest.dependencies).toMatchObject({
      "@docusaurus/core": "catalog:",
      "@docusaurus/preset-classic": "catalog:",
      "@easyops-cn/docusaurus-search-local": "catalog:",
      react: "catalog:",
      "react-dom": "catalog:",
    });
    expect(manifest.dependencies).not.toHaveProperty("vitepress");
    expect(manifest.dependencies).not.toHaveProperty("vue");
  });

  it("configures bilingual navigation, local search and a Pages-aware base", async () => {
    const config = await readRepositoryFile("apps/docs/docusaurus.config.ts");

    for (const marker of [
      'process.env.FAFA_DOCS_BASE ?? "/"',
      'defaultLocale: "zh-CN"',
      'locales: ["zh-CN", "en"]',
      'type: "localeDropdown"',
      '"@easyops-cn/docusaurus-search-local"',
      'routeBasePath: "/"',
      "trailingSlash: false",
      "showLastUpdateTime: true",
      "sitemap:",
      "editUrl",
    ]) {
      expect(config, `Docusaurus 配置缺少 ${marker}`).toContain(marker);
    }
  });

  it("contains the public shell without exposing internal engineering records", async () => {
    await Promise.all(
      [
        "apps/docs/docusaurus.config.ts",
        "apps/docs/sidebars.ts",
        "apps/docs/src/pages/index.tsx",
        "apps/docs/src/pages/index.module.css",
        "apps/docs/src/css/custom.css",
        "apps/docs/static/img/fafa.svg",
      ].map((path) => access(join(repositoryRoot, path))),
    );

    const docsManifest = await readRepositoryFile("apps/docs/package.json");
    expect(docsManifest).not.toMatch(/vitepress/i);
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
        access(join(repositoryRoot, "apps/docs/docs", path)),
        access(join(repositoryRoot, "apps/docs/i18n/en/docusaurus-plugin-content-docs/current", path)),
      ]),
    );

    const sidebars = await readRepositoryFile("apps/docs/sidebars.ts");
    for (const path of documentationPages) {
      const docId = path.replace(/\.md$/, "");
      expect(sidebars, `Docusaurus 导航缺少 ${docId}`).toContain(`"${docId}"`);
    }

    const home = await readRepositoryFile("apps/docs/src/pages/index.tsx");
    expect(home).toContain('"zh-CN"');
    expect(home).toContain("From Markdown to a WeChat draft");

    const navbar = await readRepositoryFile("apps/docs/i18n/en/docusaurus-theme-classic/navbar.json");
    const sidebar = await readRepositoryFile("apps/docs/i18n/en/docusaurus-plugin-content-docs/current.json");
    for (const label of ["Guide", "Reference", "Maintainers"]) {
      expect(`${navbar}\n${sidebar}`, `英文导航缺少 ${label}`).toContain(`"message": "${label}"`);
    }
  });

  it("documents implemented authoring capabilities and safety boundaries", async () => {
    const chinese = await Promise.all(
      documentationPages.map((path) => readRepositoryFile(join("apps/docs/docs", path))),
    ).then((pages) => pages.join("\n"));
    const english = await Promise.all(
      documentationPages.map((path) =>
        readRepositoryFile(join("apps/docs/i18n/en/docusaurus-plugin-content-docs/current", path)),
      ),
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
