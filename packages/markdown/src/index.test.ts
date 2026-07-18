import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseArticle } from "./index";

describe("parseArticle", () => {
  it("parses markdown and discovers local and remote images", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-markdown-"));
    const contentDir = join(root, "content");
    await mkdir(join(contentDir, "hello", "assets"), { recursive: true });
    await writeFile(join(contentDir, "hello", "assets", "image.png"), "image");
    const sourcePath = join(contentDir, "hello.md");
    await writeFile(
      sourcePath,
      "---\nid: hello\n---\n\n# Hello\n\n![local](./hello/assets/image.png)\n\n![](https://example.com/a.png)\n",
    );
    const parsed = await parseArticle(root, sourcePath);
    expect(parsed.manuscript.id).toBe("hello");
    expect(parsed.sourceLineOffset).toBe(3);
    expect(parsed.assets.map((asset) => asset.origin)).toEqual(["article", "remote"]);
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
});
