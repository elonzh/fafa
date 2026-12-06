import { access, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), "utf8");
}

const documentationPages = [
  "guide/getting-started.md",
  "guide/installation.md",
  "guide/web-workbench.md",
  "guide/content-library.md",
  "guide/markdown.md",
  "guide/obsidian.md",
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
      "container:verify": "node scripts/verify-container.mjs",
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

  it("builds a minimal non-root documentation image with Podman verification", async () => {
    const [containerfile, nginx, containerignore, verifier, taskfile] = await Promise.all([
      readRepositoryFile("apps/docs/Containerfile"),
      readRepositoryFile("apps/docs/nginx.conf"),
      readRepositoryFile(".containerignore"),
      readRepositoryFile("apps/docs/scripts/verify-container.mjs"),
      readRepositoryFile("Taskfile.yml"),
    ]);

    for (const marker of [
      "FROM docker.io/library/node:22-alpine AS build",
      "pnpm@11.13.1",
      "pnpm install --filter @fafa/docs --frozen-lockfile",
      "ARG FAFA_DOCS_BASE=/",
      "pnpm --filter @fafa/docs build",
      "FROM docker.io/library/nginx:1.29-alpine AS runtime",
      "COPY --from=build --chown=101:101",
      "USER 101:101",
      "EXPOSE 8080",
      "HEALTHCHECK",
    ]) {
      expect(containerfile, `Containerfile 缺少 ${marker}`).toContain(marker);
    }
    for (const marker of ["listen 8080", "location = /healthz", "try_files $uri $uri.html $uri/"]) {
      expect(nginx, `Nginx 配置缺少 ${marker}`).toContain(marker);
    }
    for (const marker of ["apps/docs/build/", "apps/docs/node_modules/"]) {
      expect(containerignore, `.containerignore 缺少 ${marker}`).toContain(marker);
    }
    for (const marker of [
      '"build"',
      '"--format"',
      '"docker"',
      '"run"',
      '"healthcheck"',
      "From Markdown to a WeChat draft",
      "快速开始",
    ]) {
      expect(verifier, `Podman 验证脚本缺少 ${marker}`).toContain(marker);
    }
    expect(taskfile).toContain("docs:container:build:");
    expect(taskfile).toContain("docs:container:verify:");
    expect(taskfile).toContain("podman build --format docker");
  });

  it("configures bilingual navigation, local search and a deployment-aware base", async () => {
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
    await access(join(repositoryRoot, "docs/architecture.md"));
    for (const internalPath of [
      "docs/architecture",
      "docs/adr",
      "docs/discovery",
      "docs/implementation",
      "docs/superpowers",
    ]) {
      expect(docsManifest).not.toContain(internalPath);
    }
    for (const legacyDirectory of ["docs/adr", "docs/discovery", "docs/superpowers"]) {
      await expect(access(join(repositoryRoot, legacyDirectory))).rejects.toThrow();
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
    for (const label of ["Guide", "Reference", "Maintainers", "GitHub"]) {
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
      "GitHub Actions",
      "GitHub Pages",
      "@elonzh/fafa",
      "SHA256SUMS",
      "fafa ui",
      "fafa service install",
      "fafa export",
      "fafa browser status",
      "fafa browser install",
      "不会自动下载",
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
      "GitHub Actions",
      "GitHub Pages",
      "@elonzh/fafa",
      "SHA256SUMS",
      "fafa ui",
      "fafa service install",
      "fafa export",
      "fafa browser status",
      "fafa browser install",
      "never downloads",
    ]) {
      expect(english, `英文文档缺少 ${marker}`).toContain(marker);
    }

    expect(chinese).toContain("省略 `contentDirs` 时");
    expect(chinese).toContain("显式指定");
    expect(chinese).not.toMatch(/自动正式发布|自动发布公众号文章/);
    expect(chinese).not.toMatch(/Electron|FaFa\.app|桌面应用/);
    expect(english).not.toMatch(/automatically publish(?:es)? (?:a |the )?WeChat article/i);
    expect(english).not.toMatch(/Electron|FaFa\.app|Desktop app/);
  });

  it("documents the Official theme refinements and four-quadrant visual review", async () => {
    const [chinese, english] = await Promise.all([
      readRepositoryFile("apps/docs/docs/reference/themes.md"),
      readRepositoryFile("apps/docs/i18n/en/docusaurus-plugin-content-docs/current/reference/themes.md"),
    ]);

    for (const marker of ["深红强调", "无左侧装饰线", "日间/夜间", "390/760"]) {
      expect(chinese, `中文主题文档缺少 ${marker}`).toContain(marker);
    }
    for (const marker of ["deep-red emphasis", "borderless quote", "day/night", "390/760"]) {
      expect(english, `英文主题文档缺少 ${marker}`).toContain(marker);
    }
  });

  it("documents the bilingual Web Workbench export and optional browser flow", async () => {
    const [chinese, english, skill] = await Promise.all([
      readRepositoryFile("apps/docs/docs/guide/web-workbench.md"),
      readRepositoryFile("apps/docs/i18n/en/docusaurus-plugin-content-docs/current/guide/web-workbench.md"),
      readRepositoryFile("skills/fafa/SKILL.md"),
    ]);

    for (const marker of [
      "HTML",
      "PDF",
      "PNG",
      "390 CSS px",
      "<FAFA_HOME>/browsers/",
      "不会调用微信公众号",
      "保持浅色",
      "当前预览显示模式",
      "fafa service install",
      "47890",
    ]) {
      expect(chinese, `中文 Web 工作台文档缺少 ${marker}`).toContain(marker);
    }
    for (const marker of [
      "HTML",
      "PDF",
      "PNG",
      "390 CSS px",
      "<FAFA_HOME>/browsers/",
      "does not call WeChat",
      "light content surface",
      "current preview appearance",
      "fafa service install",
      "47890",
    ]) {
      expect(english, `英文 Web 工作台文档缺少 ${marker}`).toContain(marker);
    }
    expect(skill).toContain("--appearance night");
    expect(skill).toContain("day|night");
    expect(skill).toContain("fafa --json ui");
    expect(skill).toContain("--article <article>");
    expect(skill).toContain("--print-url");
    expect(skill).toContain("orca tab create");
  });

  it("documents npm CLI production install, Agent Skills installation, and npm OIDC release", async () => {
    const [rootReadme, zhInstall, enInstall, zhRelease, enRelease] = await Promise.all([
      readRepositoryFile("README.md"),
      readRepositoryFile("apps/docs/docs/guide/installation.md"),
      readRepositoryFile("apps/docs/i18n/en/docusaurus-plugin-content-docs/current/guide/installation.md"),
      readRepositoryFile("apps/docs/docs/maintainers/releasing.md"),
      readRepositoryFile("apps/docs/i18n/en/docusaurus-plugin-content-docs/current/maintainers/releasing.md"),
    ]);

    for (const doc of [rootReadme, zhInstall, enInstall]) {
      expect(doc).toContain("npm install -g @elonzh/fafa");
      expect(doc).toContain("npx @elonzh/fafa");
      expect(doc).toContain("npx skills add elonzh/fafa");
      expect(doc).toContain("creating-fafa-themes");
    }
    for (const doc of [zhRelease, enRelease]) {
      expect(doc).toContain("@elonzh/fafa");
      expect(doc).toContain("Trusted Publishing");
      expect(doc).toContain("task cli:verify");
      expect(doc).toContain("task cli:publish");
    }
  });
});
