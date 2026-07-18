import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ParsedArticle } from "@fafa/markdown";
import remarkParse from "remark-parse";
import sharp from "sharp";
import { unified } from "unified";
import { describe, expect, it } from "vitest";
import {
  listCodeHighlightThemes,
  listWechatThemePresets,
  prepareWechatRichContent,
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
    const result = await renderWechatArticle(article("## Hello\n\nA **strong** paragraph."), metadata, {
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

  it("highlights fenced code with a selectable Shiki theme", async () => {
    const parsed = article("```typescript\nconst answer: number = 42\n```");
    const theme = await resolveWechatTheme("/project", "default");
    const light = await renderWechatArticle(parsed, { ...metadata, codeTheme: "github-light" }, { theme });
    const dark = await renderWechatArticle(parsed, { ...metadata, codeTheme: "github-dark" }, { theme });

    expect(listCodeHighlightThemes()).toContainEqual(
      expect.objectContaining({ id: "github-light", name: "GitHub Light" }),
    );
    expect(light.html).toContain("background-color: #fff");
    expect(light.html).toContain("color: #D73A49");
    expect(light.html).toContain('<span leaf=""');
    expect(light.html).not.toContain("class=");
    expect(dark.html).toContain("background-color: #24292e");
    expect(light.buildHash).not.toBe(dark.buildHash);
  });

  it("does not depend on RegExp v flags injected into a shared extension host", async () => {
    const nativeExec = RegExp.prototype.exec;
    // eslint-disable-next-line no-extend-native -- Simulate a legacy polyfill installed by another VS Code extension.
    RegExp.prototype.exec = function rejectUnicodeSets(input: string): RegExpExecArray | null {
      if (this.flags.includes("v")) {
        throw new SyntaxError(`Invalid flags: ${this.flags}`);
      }
      return nativeExec.call(this, input);
    };

    try {
      const parsed = article("```abap\nDATA answer TYPE i VALUE 42.\n```");
      const preparation = await prepareWechatRichContent(parsed, "github-light");

      expect(preparation.diagnostics).toEqual([]);
      expect(preparation.blocks.values().next().value).toMatchObject({
        kind: "code",
        language: "abap",
      });
    } finally {
      // eslint-disable-next-line no-extend-native -- Always restore the shared extension-host prototype.
      RegExp.prototype.exec = nativeExec;
    }
  });

  it("renders Mermaid fences to deterministic PNG assets", async () => {
    const parsed = article("## Flow\n\n```mermaid FaFa flow\nflowchart LR\n  A[Markdown] --> B[FaFa]\n```");
    const preparation = await prepareWechatRichContent(parsed, "github-light");
    const diagram = preparation.assets[0];
    expect(diagram).toMatchObject({
      mimeType: "image/png",
      purpose: "inline",
      alt: "FaFa flow",
    });
    expect(diagram?.bytes.subarray(1, 4)).toEqual(new Uint8Array([0x50, 0x4e, 0x47]));
    const stats = await sharp(diagram?.bytes).stats();
    expect(stats.channels.slice(0, 3).every((channel) => channel.max > channel.min)).toBe(true);
    expect(stats.channels).toHaveLength(3);

    const repeated = await prepareWechatRichContent(parsed, "github-light");
    expect(repeated.assets[0]?.hash).toBe(diagram?.hash);
    const dark = await prepareWechatRichContent(parsed, "github-dark");
    const darkStats = await sharp(dark.assets[0]?.bytes).stats();
    expect(darkStats.channels[0]?.mean).toBeLessThan(stats.channels[0]?.mean ?? 0);
    expect(dark.assets[0]?.hash).not.toBe(diagram?.hash);

    const theme = await resolveWechatTheme("/project", "default");
    const result = await renderWechatArticle(parsed, metadata, {
      theme,
      preparation,
      assetUrls: new Map([[diagram?.id ?? "", "data:image/png;base64,diagram"]]),
      assetHashes: new Map([[diagram?.id ?? "", diagram?.hash ?? ""]]),
    });
    expect(result.html).toContain('src="data:image/png;base64,diagram"');
    expect(result.html).toContain('alt="FaFa flow"');
    expect(result.html).not.toContain("flowchart LR");
    expect(result.assets).toContainEqual(diagram);
    expect(result.diagnostics).toEqual([]);
  });

  it("reports invalid Mermaid syntax without emitting an unsafe diagram", async () => {
    const parsed = article("## Broken\n\n```mermaid\nthis is not a diagram\n```");
    const preparation = await prepareWechatRichContent(parsed, "github-light");

    expect(preparation.assets).toEqual([]);
    expect(preparation.diagnostics).toContainEqual(
      expect.objectContaining({ code: "MERMAID_RENDER_FAILED", severity: "error" }),
    );
  });

  it("adds source line markers only when requested for an interactive preview", async () => {
    const parsed = article("## Hello\n\nParagraph.");
    parsed.sourceLineOffset = 7;
    const theme = await resolveWechatTheme("/project", "default");
    const delivery = await renderWechatArticle(parsed, metadata, { theme });
    const preview = await renderWechatArticle(parsed, metadata, {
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
      const result = await renderWechatArticle(article("## Theme\n\nParagraph."), metadata, { theme });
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
      const result = await renderWechatArticle(article("Paragraph."), metadata, { theme });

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
    const result = await renderWechatArticle(article("## Hello\n\nParagraph."), metadata, { theme });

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
    const first = await renderWechatArticle(parsed, metadata, {
      theme: defaultTheme,
      assetHashes: new Map([["cover", "hash-a"]]),
    });
    const second = await renderWechatArticle(parsed, metadata, {
      theme: defaultTheme,
      assetHashes: new Map([["cover", "hash-b"]]),
    });
    const themed = await renderWechatArticle(parsed, metadata, { theme: minimalTheme });

    expect(first.buildHash).not.toBe(second.buildHash);
    expect(first.buildHash).not.toBe(themed.buildHash);
  });
});
