import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ParsedArticle, parseArticleContent } from "@fafa/markdown";
import remarkParse from "remark-parse";
import sharp from "sharp";
import { unified } from "unified";
import { describe, expect, it } from "vitest";
import {
  listCodeHighlightThemes,
  listImageCaptionModes,
  listWechatThemePresets,
  prepareWechatRichContent,
  renderWechatArticle,
  resolveWechatTheme,
  validateWechatHtml,
} from "../index.js";
import { resolveMathJaxModuleUrl } from "../latex.js";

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
    miniProgramCards: new Map(),
    miniProgramLinks: new Map(),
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
      { id: "official", name: "公文红" },
    ]);
    expect(listWechatThemePresets("en")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "default", name: "Classic Blue" }),
        expect.objectContaining({ id: "minimal", name: "Minimal Monochrome" }),
        expect.objectContaining({ id: "official", name: "Official Document" }),
      ]),
    );
    expect(listCodeHighlightThemes("en")[0]?.description).toBe("A clear, neutral light code theme.");
    expect(listImageCaptionModes("en")).toContainEqual(
      expect.objectContaining({ id: "none", name: "Hidden" }),
    );
  });

  it("renders the official preset with compact nested blocks and distinct red emphasis", async () => {
    const theme = await resolveWechatTheme("/project", "official");
    const result = await renderWechatArticle(
      article(
        "## 工作通知\n\n正文段落包含**重点事项**、[办事指南](https://example.com)和`材料编号`。\n\n### 办理要求\n\n> 请按要求提交材料。\n\n- 身份证明\n- 申请材料\n\n| 材料 | 份数 |\n| --- | --- |\n| 申请表 | 1 |",
      ),
      metadata,
      { theme },
    );
    const articleStyle = result.html.match(/^<section style="([^"]*)"/u)?.[1];
    const heading = result.html.match(/<h3\b[\s\S]*?办理要求[\s\S]*?<\/h3>/u)?.[0];
    const quote = result.html.match(
      /<section\b(?=[^>]*style="[^"]*background: #f8fafc)[\s\S]*?<\/section>/u,
    )?.[0];
    const list = result.html.match(/<ul\b[\s\S]*?<\/ul>/u)?.[0];
    const strong = result.html.match(/<strong\b[\s\S]*?重点事项[\s\S]*?<\/strong>/u)?.[0];

    expect(result.html).toContain("font-family: SimSun, STSong, serif");
    expect(articleStyle).toContain("background: #fff");
    expect(articleStyle).toContain("line-height: 1.88");
    expect(articleStyle).toContain("letter-spacing: 0.02em");
    expect(result.html).toContain("text-indent: 2em");
    expect(result.html).toContain("border-bottom: 2px solid #9f1239");
    expect(heading).toContain("border-left: 3px solid #9f1239");
    expect(quote).not.toContain("border-left");
    expect(quote).toContain("text-indent: 0");
    expect(list).toContain("padding-left: 1.2em");
    expect(list).toContain("margin: 0.2em 0");
    expect(list).toContain("text-indent: 0");
    expect(strong).toContain("color: #9f1239");
    expect(result.html).not.toContain("class=");
    expect(result.diagnostics).toEqual([]);
  });

  it("renders standalone image captions with all supported selection modes", async () => {
    const parsed = article('# 示例\n\n![替代文字](asset://photo "标题文字")');
    parsed.assets.push({
      id: "photo",
      source: "./images/photo.png",
      origin: "article",
      purpose: "inline",
      alt: "替代文字",
      title: "标题文字",
      filename: "asset-hash.png",
    });
    const theme = await resolveWechatTheme("/project", "default");
    const assetUrls = new Map([["photo", "data:image/png;base64,photo"]]);
    const expected = new Map([
      ["title-first", "标题文字"],
      ["alt-first", "替代文字"],
      ["title-only", "标题文字"],
      ["alt-only", "替代文字"],
      ["filename", "photo.png"],
    ]);
    const hashes = new Set<string>();

    expect(listImageCaptionModes().map(({ id }) => id)).toEqual([
      "title-first",
      "alt-first",
      "title-only",
      "alt-only",
      "filename",
      "none",
    ]);
    for (const mode of listImageCaptionModes()) {
      const result = await renderWechatArticle(
        parsed,
        { ...metadata, imageCaption: mode.id },
        { theme, assetUrls },
      );
      hashes.add(result.buildHash);
      const caption = expected.get(mode.id);
      if (caption) {
        expect(result.html, mode.id).toContain(`<span leaf="">${caption}</span></p>`);
        expect(result.html, mode.id).toContain("font-size: 0.85em");
      } else {
        expect(result.html.match(/<p\b/g) ?? [], mode.id).toHaveLength(0);
      }
      expect(result.html, mode.id).not.toContain("class=");
      expect(result.diagnostics, mode.id).toEqual([]);
    }
    expect(hashes.size).toBe(6);

    const fallback = article("# 示例\n\n![替代文字](asset://photo)");
    fallback.assets.push(parsed.assets[0]!);
    const titleFallback = await renderWechatArticle(
      fallback,
      { ...metadata, imageCaption: "title-first" },
      { theme, assetUrls },
    );
    expect(titleFallback.html).toContain('<span leaf="">替代文字</span></p>');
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

    const filenameCaption = await renderWechatArticle(
      parsed,
      { ...metadata, imageCaption: "filename" },
      {
        theme,
        preparation,
        assetUrls: new Map([[diagram?.id ?? "", "data:image/png;base64,diagram"]]),
      },
    );
    expect(filenameCaption.html).toContain(`<span leaf="">${diagram?.filename ?? ""}</span></p>`);
  });

  it("reports invalid Mermaid syntax without emitting an unsafe diagram", async () => {
    const parsed = article("## Broken\n\n```mermaid\nthis is not a diagram\n```");
    const preparation = await prepareWechatRichContent(parsed, "github-light");

    expect(preparation.assets).toEqual([]);
    expect(preparation.diagnostics).toContainEqual(
      expect.objectContaining({ code: "MERMAID_RENDER_FAILED", severity: "error" }),
    );
  });

  it("renders inline and display LaTeX formulas to deterministic PNG assets", async () => {
    const parsed = await parseArticleContent(
      "/project",
      "/project/content",
      [
        "---",
        "title: Math",
        "---",
        "",
        "Inline $E = mc^2$ formula.",
        "",
        "$$",
        "\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}",
        "$$",
      ].join("\n"),
      "/project/content/math.md",
    );
    const preparation = await prepareWechatRichContent(parsed, "github-light");

    expect(preparation.diagnostics).toEqual([]);
    expect(preparation.assets).toHaveLength(2);
    for (const formula of preparation.assets) {
      expect(formula).toMatchObject({
        mimeType: "image/png",
        purpose: "inline",
        transformKey: expect.stringMatching(/^mathjax-4\./),
      });
      expect(formula.bytes.subarray(1, 4)).toEqual(new Uint8Array([0x50, 0x4e, 0x47]));
      const stats = await sharp(formula.bytes).stats();
      expect(stats.channels.slice(0, 3).every((channel) => channel.max > channel.min)).toBe(true);
      expect(stats.channels[3]?.min).toBe(0);
    }

    const repeated = await prepareWechatRichContent(parsed, "github-light");
    expect(repeated.assets.map(({ hash }) => hash)).toEqual(preparation.assets.map(({ hash }) => hash));

    const theme = await resolveWechatTheme("/project", "default");
    const assetUrls = new Map(
      preparation.assets.map((asset, index) => [asset.id, `data:image/png;base64,formula-${index}`]),
    );
    const result = await renderWechatArticle(parsed, metadata, {
      theme,
      preparation,
      assetUrls,
    });

    expect(result.html).toContain('alt="LaTeX: E = mc^2"');
    expect(result.html).toContain("vertical-align:");
    expect(result.html).toContain("text-align: center");
    expect(result.html).not.toContain('<span leaf="">\\frac');
    expect(result.html).not.toContain("class=");
    expect(result.assets).toEqual(expect.arrayContaining(preparation.assets));
    expect(result.diagnostics).toEqual([]);
  });

  it("reports invalid or externally extensible LaTeX without emitting assets", async () => {
    for (const source of [String.raw`$\badcommand{x}$`, String.raw`$\href{https://example.com}{x}$`]) {
      const parsed = await parseArticleContent(
        "/project",
        "/project/content",
        `---\ntitle: Broken\n---\n\n${source}\n`,
        "/project/content/broken-math.md",
      );
      const preparation = await prepareWechatRichContent(parsed, "github-light");

      expect(preparation.assets).toEqual([]);
      expect(preparation.diagnostics).toContainEqual(
        expect.objectContaining({ code: "LATEX_RENDER_FAILED", severity: "error" }),
      );
    }
  });

  it("converts Windows and POSIX absolute MathJax module paths to file URLs", () => {
    expect(
      resolveMathJaxModuleUrl(
        "D:/a/fafa/fafa/node_modules/.pnpm/mathjax@4.1.3/node_modules/mathjax/input/tex-base.js",
      ),
    ).toBe("file:///D:/a/fafa/fafa/node_modules/.pnpm/mathjax@4.1.3/node_modules/mathjax/input/tex-base.js");
    expect(resolveMathJaxModuleUrl("C:\\Users\\demo user\\tex #1.js")).toBe(
      "file:///C:/Users/demo%20user/tex%20%231.js",
    );
    expect(resolveMathJaxModuleUrl("file:///D:/already/url.js")).toBe("file:///D:/already/url.js");
    expect(resolveMathJaxModuleUrl("node:worker_threads")).toBe("node:worker_threads");
    expect(
      resolveMathJaxModuleUrl(
        "@mathjax/mathjax-newcm-font/mjs/svg.js",
        () => "D:\\a\\fafa\\node_modules\\@mathjax\\mathjax-newcm-font\\mjs\\svg.js",
      ),
    ).toBe("file:///D:/a/fafa/node_modules/@mathjax/mathjax-newcm-font/mjs/svg.js");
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
      const result = await renderWechatArticle(
        article("## Theme\n\nParagraph.\n\n- First item\n- Second item"),
        metadata,
        { theme },
      );
      const articleStyle = result.html.match(/^<section style="([^"]*)"/u)?.[1];
      const list = result.html.match(/<ul\b[\s\S]*?<\/ul>/u)?.[0];

      expect(result.diagnostics, preset.id).toEqual([]);
      expect(result.html, preset.id).toContain('style="');
      expect(result.html, preset.id).not.toContain("class=");
      expect(articleStyle, preset.id).toContain("background: #fff");
      expect(list, preset.id).toContain("padding-left: 1.2em");
      expect(list, preset.id).toContain("margin: 0.2em 0");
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

  it("renders miniprogram cards, text links, and image links in both preview and final WeChat modes", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-render-mp-"));
    const cardPng = await sharp({
      create: { width: 500, height: 400, channels: 4, background: { r: 7, g: 193, b: 96, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const bannerPng = await sharp({
      create: { width: 400, height: 200, channels: 4, background: { r: 37, g: 99, b: 235, alpha: 1 } },
    })
      .png()
      .toBuffer();
    await writeFile(join(root, "card.png"), cardPng);
    await writeFile(join(root, "banner.png"), bannerPng);

    const parsed = await parseArticleContent(
      root,
      root,
      [
        "---",
        "title: 小程序嵌入",
        "---",
        "",
        "点击 [进入首页](miniprogram://shop?src=article) 查看详情。",
        "",
        "[![促销海报](./banner.png)](miniprogram://wx1234567890abcdef/pages/promo)",
        "",
        "```miniprogram",
        "ref: shop",
        "title: 精选好物卡片",
        "path: pages/product/detail?id=42",
        "image: ./card.png",
        "```",
        "",
      ].join("\n"),
      join(root, "post.md"),
    );

    const theme = await resolveWechatTheme(root, "default");
    const miniprograms = {
      shop: {
        appId: "wxabcdef1234567890",
        nickname: "示例商店",
        path: "pages/index/index",
        fallbackUrl: "https://example.com/shop",
        serviceType: 0 as const,
      },
    };
    const resolvedAssets = parsed.assets.map((asset, index) => ({
      ...asset,
      hash: `hash-${index}`,
      mimeType: "image/png",
      bytes: index === 0 ? new Uint8Array(bannerPng) : new Uint8Array(cardPng),
      filename: index === 0 ? "banner.png" : "card.png",
      transformKey: "original",
    }));
    const previewUrls = new Map(
      resolvedAssets.map((asset) => [
        asset.id,
        `data:image/png;base64,${Buffer.from(asset.bytes).toString("base64")}`,
      ]),
    );
    const finalUrls = new Map(
      resolvedAssets.map((asset, index) => [asset.id, `https://mmbiz.qpic.cn/mp-${index}`]),
    );

    const preview = await renderWechatArticle(parsed, metadata, {
      theme,
      assets: resolvedAssets,
      assetUrls: previewUrls,
      miniprograms,
    });
    expect(preview.diagnostics).toEqual([]);
    expect(preview.html).not.toContain("<mp-common-miniprogram");
    expect(preview.html).toContain('data-miniprogram-appid="wxabcdef1234567890"');
    expect(preview.html).toContain('data-miniprogram-path="pages/index/index?src=article"');
    expect(preview.html).toContain('data-miniprogram-type="text"');
    expect(preview.html).toContain('data-miniprogram-type="image"');
    expect(preview.html).toContain('data-miniprogram-type="card"');
    expect(preview.html).toContain("精选好物卡片");
    expect(preview.html).not.toContain("class=");

    const finalRender = await renderWechatArticle(parsed, metadata, {
      theme,
      assets: resolvedAssets,
      assetUrls: finalUrls,
      final: true,
      miniprograms,
    });
    expect(finalRender.diagnostics).toEqual([]);
    expect(finalRender.html).toContain("<mp-common-miniprogram");
    expect(finalRender.html).toContain('data-miniprogram-appid="wxabcdef1234567890"');
    expect(finalRender.html).toContain('data-miniprogram-path="pages/product/detail?id=42"');
    expect(finalRender.html).toContain('data-miniprogram-title="精选好物卡片"');
    expect(finalRender.html).toContain('data-miniprogram-imageurl="https://mmbiz.qpic.cn/mp-1"');
    expect(finalRender.html).toContain('data-miniprogram-nickname="示例商店"');
    expect(finalRender.html).toContain('data-miniprogram-servicetype="0"');
    expect(finalRender.html).toContain('href="https://example.com/shop"');
    expect(finalRender.html).toContain('data-miniprogram-appid="wx1234567890abcdef"');
    expect(finalRender.html).not.toContain("class=");
    expect(finalRender.html).not.toContain("data:image/");

    const updatedConfigRender = await renderWechatArticle(parsed, metadata, {
      theme,
      assets: resolvedAssets,
      assetUrls: previewUrls,
      miniprograms: {
        shop: { ...miniprograms.shop, nickname: "改名后的商店" },
      },
    });
    expect(updatedConfigRender.buildHash).not.toBe(preview.buildHash);
  });

  it("reports missing miniprogram aliases, non-5:4 card image warnings, and final data URLs", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-render-mp-diag-"));
    const widePng = await sharp({
      create: { width: 800, height: 400, channels: 4, background: { r: 20, g: 20, b: 20, alpha: 1 } },
    })
      .png()
      .toBuffer();
    await writeFile(join(root, "wide.png"), widePng);

    const parsed = await parseArticleContent(
      root,
      root,
      [
        "---",
        "title: 校验测试",
        "---",
        "",
        "[未知别名](miniprogram://missing/pages/index)",
        "",
        "```miniprogram",
        "appId: wx1234567890abcdef",
        "title: 宽图卡片",
        "image: ./wide.png",
        "```",
        "",
      ].join("\n"),
      join(root, "diag.md"),
    );

    const theme = await resolveWechatTheme(root, "default");
    const resolvedAssets = parsed.assets.map((asset) => ({
      ...asset,
      hash: "wide-hash",
      mimeType: "image/png",
      bytes: new Uint8Array(widePng),
      filename: "wide.png",
      transformKey: "original",
    }));
    const rendered = await renderWechatArticle(parsed, metadata, {
      theme,
      assets: resolvedAssets,
      assetUrls: new Map(resolvedAssets.map((asset) => [asset.id, "https://mmbiz.qpic.cn/wide"])),
    });

    expect(rendered.diagnostics).toContainEqual(
      expect.objectContaining({ code: "MINIPROGRAM_ALIAS_NOT_FOUND", severity: "error" }),
    );
    expect(rendered.diagnostics).toContainEqual(
      expect.objectContaining({ code: "MINIPROGRAM_CARD_IMAGE_ASPECT_RATIO", severity: "warning" }),
    );
    expect(
      validateWechatHtml(
        '<mp-common-miniprogram data-miniprogram-imageurl="data:image/png;base64,AA=="></mp-common-miniprogram>',
        true,
      ),
    ).toContainEqual(expect.objectContaining({ code: "WECHAT_DATA_URL", severity: "error" }));
  });

  it("preserves GFM list start, task checkbox states, table alignment, CSS tutorial code, pure-image final HTML, non-source final math alt, and Mermaid var() text", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-render-fidelity-"));
    const theme = await resolveWechatTheme(root, "default");
    const parsed = await parseArticleContent(
      root,
      root,
      [
        "---",
        "title: 保真度测试",
        "---",
        "",
        "3. Third item",
        "4. Fourth item",
        "",
        "- [x] Done task",
        "- [ ] Pending task",
        "",
        "| Left | Center | Right |",
        "| :--- | :---: | ---: |",
        "| a | b | c |",
        "",
        "```css",
        ".demo { position: absolute; display: grid; color: var(--fg); }",
        "```",
        "",
        "Inline formula $x^2 + y^2 = z^2$.",
        "",
        "```mermaid",
        "flowchart LR",
        '  A["CSS var(--text)"] --> B["Done"]',
        "```",
        "",
      ].join("\n"),
      join(root, "fidelity.md"),
    );
    const fidelityMetadata = {
      title: "保真度测试",
      comments: { open: false, fansOnly: false },
      imageCaption: "none" as const,
    };
    const preparation = await prepareWechatRichContent(parsed, "github-light");
    const finalUrls = new Map(
      preparation.assets.map((asset, index) => [asset.id, `https://mmbiz.qpic.cn/fidelity-${index}`]),
    );

    const rendered = await renderWechatArticle(parsed, fidelityMetadata, {
      theme,
      preparation,
      assets: preparation.assets,
      assetUrls: finalUrls,
      final: true,
    });

    expect(rendered.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
    expect(rendered.html).toContain('start="3"');
    expect(rendered.html).toContain("☑ ");
    expect(rendered.html).toContain("☐ ");
    expect(rendered.html).toContain("text-align: center");
    expect(rendered.html).toContain("text-align: right");
    expect(rendered.html).toContain("color: #4b5563");
    expect(rendered.html).not.toContain("x^2 + y^2 = z^2");
    expect(rendered.html).toContain('alt="行内数学公式"');
    expect(
      validateWechatHtml(
        '<section><p><a data-miniprogram-type="image" href="https://example.com"><img src="https://mmbiz.qpic.cn/a.png" alt="banner"></a></p></section>',
        true,
      ),
    ).toEqual([]);
  });
});
