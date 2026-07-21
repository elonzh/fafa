import { access, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

async function readRepositoryFile(path: string): Promise<string> {
  return readFile(join(repositoryRoot, path), "utf8");
}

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
});
