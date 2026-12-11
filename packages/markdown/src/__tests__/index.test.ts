import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseArticle } from "../index";

describe("parseArticle", () => {
  it("parses markdown and discovers local and remote images", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-markdown-"));
    const contentDir = join(root, "content");
    await mkdir(join(contentDir, "hello", "assets"), { recursive: true });
    await writeFile(join(contentDir, "hello", "assets", "image.png"), "image");
    const sourcePath = join(contentDir, "hello.md");
    await writeFile(
      sourcePath,
      '---\nid: hello\n---\n\n# Hello\n\n![local](./hello/assets/image.png "本地图片")\n\n![](https://example.com/a.png)\n',
    );
    const parsed = await parseArticle(root, sourcePath);
    expect(parsed.manuscript.id).toBe("hello");
    expect(parsed.sourceLineOffset).toBe(3);
    expect(parsed.assets.map((asset) => asset.origin)).toEqual(["article", "remote"]);
    expect(parsed.assets[0]).toMatchObject({ alt: "local", title: "本地图片" });
    expect(parsed.diagnostics).toEqual([]);
  });

  it("rejects raw HTML and paths outside the project", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-markdown-"));
    const contentDir = join(root, "content");
    await mkdir(contentDir, { recursive: true });
    const sourcePath = join(contentDir, "bad.md");
    await writeFile(sourcePath, "<div>bad</div>\n\n![](../../secret.png)\n");
    const parsed = await parseArticle(root, sourcePath);
    expect(parsed.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      "RAW_HTML_NOT_ALLOWED",
      "ASSET_OUTSIDE_PROJECT",
    ]);
  });

  it("expands Obsidian note, block, image, and aliased internal-link syntax", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-vault-markdown-"));
    const posts = join(root, "文章");
    const shared = join(root, "共享片段");
    await mkdir(posts, { recursive: true });
    await mkdir(shared, { recursive: true });
    await writeFile(join(posts, "cover.png"), "image");
    await writeFile(
      join(shared, "关注.md"),
      "---\ntags:\n  - shared\n---\n欢迎关注 FaFa，获取后续更新。 ^follow\n\n## 说明\n\n这是一段共享说明。\n",
    );
    const sourcePath = join(posts, "公众号文章.md");
    await writeFile(
      sourcePath,
      "---\nname: Obsidian 文章\n---\n# 正文\n\n![[共享片段/关注#^follow]]\n\n![[共享片段/关注#说明]]\n\n![[cover.png|封面]]\n\n参见 [[其他笔记|延伸阅读]]。\n",
    );

    const parsed = await parseArticle(root, sourcePath);

    expect(parsed.manuscript.id).toBe("文章/公众号文章");
    expect(parsed.manuscript.markdown).toContain("欢迎关注 FaFa");
    expect(parsed.manuscript.markdown).toContain("这是一段共享说明");
    expect(parsed.manuscript.markdown).toContain("参见 延伸阅读");
    expect(parsed.manuscript.markdown).not.toContain("![[");
    expect(parsed.assets).toMatchObject([{ source: "./cover.png", origin: "article" }]);
    expect(parsed.diagnostics).toEqual([]);
  });

  it("rejects circular Obsidian embeds", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-vault-cycle-"));
    await writeFile(join(root, "A.md"), "![[B]]\n");
    await writeFile(join(root, "B.md"), "![[A]]\n");

    await expect(parseArticle(root, join(root, "A.md"))).rejects.toThrow("Circular");
  });

  it("does not expand Obsidian syntax inside inline or fenced code", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-vault-code-"));
    const sourcePath = join(root, "Code.md");
    await writeFile(sourcePath, "# 示例\n\n`![[不存在]]`\n\n```markdown\n![[仍然不存在]]\n```\n");

    const parsed = await parseArticle(root, sourcePath);

    expect(parsed.manuscript.markdown).toContain("`![[不存在]]`");
    expect(parsed.manuscript.markdown).toContain("![[仍然不存在]]");
  });

  it("restores more than ten protected code spans without prefix collisions", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-vault-many-code-"));
    const sourcePath = join(root, "ManyCode.md");
    const inlineSpans = Array.from({ length: 12 }, (_, index) => `\`code-${index}\``).join(" ");
    await writeFile(
      sourcePath,
      `---\ntitle: Many Code\n---\n\n${inlineSpans}\n\n\`\`\`ts\nconst ok = true;\n\`\`\`\n`,
    );

    const parsed = await parseArticle(root, sourcePath);

    expect(parsed.manuscript.markdown).toContain("`code-10`");
    expect(parsed.manuscript.markdown).toContain("`code-11`");
    expect(parsed.manuscript.markdown).toContain("```ts\nconst ok = true;\n```");
    expect(parsed.diagnostics).toEqual([]);
  });

  it("parses inline and display LaTeX formulas without treating currency as math", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-markdown-math-"));
    const sourcePath = join(root, "Math.md");
    await writeFile(
      sourcePath,
      [
        "# 公式",
        "",
        "质能方程 $E = mc^2$，商品价格是 $5。",
        "",
        "$$",
        "\\int_0^1 x^2\\,dx = \\frac{1}{3}",
        "$$",
      ].join("\n"),
    );

    const parsed = await parseArticle(root, sourcePath);
    const nodes: Array<{ type: string; value?: string }> = [];
    const visit = (node: { type: string; value?: string; children?: unknown[] }) => {
      nodes.push(node);
      for (const child of node.children ?? []) {
        visit(child as { type: string; value?: string; children?: unknown[] });
      }
    };
    visit(parsed.tree);

    expect(nodes).toContainEqual(expect.objectContaining({ type: "inlineMath", value: "E = mc^2" }));
    expect(nodes).toContainEqual(
      expect.objectContaining({ type: "math", value: "\\int_0^1 x^2\\,dx = \\frac{1}{3}" }),
    );
    expect(nodes).toContainEqual(expect.objectContaining({ type: "text", value: "，商品价格是 $5。" }));
  });

  it("parses miniprogram cards, text links, image links, and shared snippet card images", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-markdown-miniprogram-"));
    const posts = join(root, "posts");
    const snippets = join(root, "snippets");
    await mkdir(posts, { recursive: true });
    await mkdir(snippets, { recursive: true });
    await writeFile(join(posts, "banner.png"), "banner");
    await writeFile(join(snippets, "card.png"), "card");
    await writeFile(
      join(snippets, "cta.md"),
      [
        "```miniprogram",
        "ref: shop",
        "title: 共享好物卡片",
        "path: /pages/product/detail?id=42",
        "image: ./card.png",
        "```",
        "",
      ].join("\n"),
    );

    const sourcePath = join(posts, "article.md");
    await writeFile(
      sourcePath,
      [
        "---",
        "title: 小程序测试",
        "---",
        "",
        '点击 [进入商城](miniprogram://shop/pages/home?from=post "示例商店") 或 [直连](miniprogram://wx1234567890abcdef/pages/index)。',
        "",
        "[![活动海报](./banner.png)](miniprogram://shop/pages/promo)",
        "",
        "![[snippets/cta]]",
        "",
      ].join("\n"),
    );

    const parsed = await parseArticle(root, sourcePath);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.assets.map((asset) => asset.origin)).toEqual(["article", "shared"]);
    expect([...parsed.miniProgramLinks.values()]).toEqual([
      { kind: "text", ref: "shop", path: "pages/home?from=post", nickname: "示例商店" },
      { kind: "text", appId: "wx1234567890abcdef", path: "pages/index" },
      { kind: "image", ref: "shop", path: "pages/promo" },
    ]);
    expect([...parsed.miniProgramCards.values()]).toEqual([
      {
        ref: "shop",
        title: "共享好物卡片",
        path: "pages/product/detail?id=42",
        imageAssetId: parsed.assets[1]?.id,
      },
    ]);
  });

  it("reports diagnostics for invalid miniprogram cards and links", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-markdown-miniprogram-bad-"));
    const sourcePath = join(root, "bad.md");
    await writeFile(
      sourcePath,
      [
        "---",
        "title: 无效小程序",
        "---",
        "",
        "[坏链接](miniprogram://)",
        "",
        "```miniprogram",
        "appId: bad-id",
        "unknown: 1",
        "image: ../outside.png",
        "```",
        "",
      ].join("\n"),
    );

    const parsed = await parseArticle(root, sourcePath);
    const codes = parsed.diagnostics.map((diagnostic) => diagnostic.code);
    expect(codes).toContain("MINIPROGRAM_LINK_INVALID");
    expect(codes).toContain("MINIPROGRAM_CARD_INVALID");
    expect(codes).toContain("ASSET_OUTSIDE_PROJECT");
  });

  it("protects fenced code inside blockquotes and resolves reference-style links, images, and titled shared images", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-markdown-fidelity-"));
    const posts = join(root, "posts");
    const shared = join(root, "shared");
    await mkdir(posts, { recursive: true });
    await mkdir(shared, { recursive: true });
    await writeFile(join(shared, "diagram.png"), "png");
    await writeFile(join(shared, "snippet.md"), '![Shared Diagram](./diagram.png "Shared Caption")\n');
    const sourcePath = join(posts, "post.md");
    await writeFile(
      sourcePath,
      [
        "---",
        "title: Fidelity",
        "---",
        "",
        "> ```md",
        "> ![[does-not-exist-in-quote]]",
        "> ```",
        "",
        "![[snippet]]",
        "",
        "See [FaFa Docs][docs] and ![Ref Image][pic].",
        "",
        '[docs]: https://elonzh.github.io/fafa/ "Docs"',
        "[pic]: ../shared/diagram.png",
        "",
      ].join("\n"),
    );

    const parsed = await parseArticle(root, sourcePath);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.assets).toHaveLength(2);
    expect(parsed.assets[0]).toMatchObject({ title: "Shared Caption" });
    expect(parsed.assets[1]).toMatchObject({ alt: "Ref Image" });
  });
});
