import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ParsedArticle } from "@fafa/markdown";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { describe, expect, it } from "vitest";
import {
  listWechatThemePresets,
  renderWechatArticle,
  resolveWechatTheme,
  validateWechatHtml,
} from "./index.js";

function article(markdown: string): ParsedArticle {
  return {
    manuscript: {
      id: "hello",
      projectRoot: "/project",
      articleDir: "/project/content",
      sourcePath: "/project/content/hello.md",
      markdown,
      frontmatter: {},
    },
    tree: unified().use(remarkParse).parse(markdown),
    assets: [],
    diagnostics: [],
    sourceLineOffset: 0,
  };
}

const metadata = {
  title: "Hello",
  comments: { open: false, fansOnly: false },
};

describe("wechat renderer", () => {
  it("renders preset CSS as deterministic inline HTML", async () => {
    const theme = await resolveWechatTheme("/project", "default");
    const result = renderWechatArticle(article("## Hello\n\nA **strong** paragraph."), metadata, {
      theme,
    });

    expect(result.html).toContain('<span leaf="">Hello</span>');
    expect(result.html).toContain("border-left: 4px solid #2563eb");
    expect(result.html).not.toContain("class=");
    expect(result.diagnostics).toEqual([]);
  });

  it("provides a set of named preset themes", () => {
    expect(listWechatThemePresets()).toMatchObject([
      { id: "default", name: "经典蓝" },
      { id: "minimal", name: "极简黑白" },
      { id: "warm", name: "暖橙人文" },
      { id: "tech", name: "科技青" },
      { id: "elegant", name: "雅致金棕" },
      { id: "green", name: "自然绿" },
    ]);
  });

  it("adds source line markers only when requested for an interactive preview", async () => {
    const parsed = article("## Hello\n\nParagraph.");
    parsed.sourceLineOffset = 7;
    const theme = await resolveWechatTheme("/project", "default");
    const delivery = renderWechatArticle(parsed, metadata, { theme });
    const preview = renderWechatArticle(parsed, metadata, {
      theme,
      includeSourceLocations: true,
    });

    expect(delivery.html).not.toContain("data-fafa-line");
    expect(preview.html).toContain('data-fafa-line="8"');
    expect(preview.html).toContain('data-fafa-line="10"');
  });

  it("resolves every preset to valid inline HTML", async () => {
    for (const preset of listWechatThemePresets()) {
      const theme = await resolveWechatTheme("/project", preset.id);
      const result = renderWechatArticle(article("## Theme\n\nParagraph."), metadata, { theme });
      expect(result.diagnostics, preset.id).toEqual([]);
      expect(result.html, preset.id).toContain('style="');
      expect(result.html, preset.id).not.toContain("class=");
    }
  });

  it("loads preset CSS from the packaged application resource directory", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-packaged-themes-"));
    await writeFile(join(root, "base.css"), ".fafa-article { color: #112233; }");
    await writeFile(join(root, "default.css"), ".fafa-paragraph { padding-left: 23px; }");
    const previousDirectory = process.env.FAFA_INTERNAL_THEMES_DIR;

    try {
      process.env.FAFA_INTERNAL_THEMES_DIR = root;
      const theme = await resolveWechatTheme("/project", "default");
      const result = renderWechatArticle(article("Paragraph."), metadata, { theme });

      expect(result.html).toContain("color: #112233");
      expect(result.html).toContain("padding-left: 23px");
    } finally {
      if (previousDirectory === undefined) delete process.env.FAFA_INTERNAL_THEMES_DIR;
      else process.env.FAFA_INTERNAL_THEMES_DIR = previousDirectory;
    }
  });

  it("rejects a relative packaged theme resource directory", async () => {
    const previousDirectory = process.env.FAFA_INTERNAL_THEMES_DIR;
    try {
      process.env.FAFA_INTERNAL_THEMES_DIR = "themes";
      await expect(resolveWechatTheme("/project", "default")).rejects.toMatchObject({
        code: "CONFIG_INVALID",
      });
    } finally {
      if (previousDirectory === undefined) delete process.env.FAFA_INTERNAL_THEMES_DIR;
      else process.env.FAFA_INTERNAL_THEMES_DIR = previousDirectory;
    }
  });

  it("inlines custom CSS selectors and variables", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-theme-"));
    await writeFile(
      join(root, "brand.css"),
      [
        ".fafa-article { --brand: #123456; }",
        ".fafa-heading-2 + .fafa-paragraph { color: var(--brand); padding-left: 17px; }",
        ".fafa-paragraph span[leaf] { text-decoration: underline; }",
      ].join("\n"),
    );
    const theme = await resolveWechatTheme(root, "brand.css");
    const result = renderWechatArticle(article("## Hello\n\nParagraph."), metadata, { theme });

    expect(result.html).toContain("color: #123456");
    expect(result.html).toContain("padding-left: 17px");
    expect(result.html).toContain("text-decoration: underline");
    expect(result.html).not.toContain("var(");
    expect(result.html).not.toContain("class=");
  });

  it("rejects unsafe or non-inlineable custom CSS", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-theme-unsafe-"));
    await writeFile(join(root, "unsafe.css"), ".fafa-article { background: url(https://example.com/x); }");

    await expect(resolveWechatTheme(root, "unsafe.css")).rejects.toMatchObject({
      code: "CONFIG_INVALID",
    });
  });

  it("detects final unresolved assets", () => {
    expect(validateWechatHtml('<p><span leaf="">x</span><img src="asset://x"></p>', true)).toMatchObject([
      { code: "WECHAT_UNRESOLVED_ASSET", severity: "error" },
    ]);
  });

  it("includes resolved asset hashes and theme CSS in the build identity", async () => {
    const parsed = article("Hello");
    const defaultTheme = await resolveWechatTheme("/project", "default");
    const minimalTheme = await resolveWechatTheme("/project", "minimal");
    const first = renderWechatArticle(parsed, metadata, {
      theme: defaultTheme,
      assetHashes: new Map([["cover", "hash-a"]]),
    });
    const second = renderWechatArticle(parsed, metadata, {
      theme: defaultTheme,
      assetHashes: new Map([["cover", "hash-b"]]),
    });
    const themed = renderWechatArticle(parsed, metadata, { theme: minimalTheme });

    expect(first.buildHash).not.toBe(second.buildHash);
    expect(first.buildHash).not.toBe(themed.buildHash);
  });
});
