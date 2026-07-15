import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseArticle } from "./index";

describe("parseArticle", () => {
  it("parses markdown and discovers local and remote images", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-markdown-"));
    const articleDir = join(root, "content", "hello");
    await mkdir(join(articleDir, "assets"), { recursive: true });
    await writeFile(join(articleDir, "assets", "image.png"), "image");
    await writeFile(
      join(articleDir, "index.md"),
      "---\nid: hello\n---\n\n# Hello\n\n![local](./assets/image.png)\n\n![](https://example.com/a.png)\n",
    );
    const parsed = await parseArticle(root, articleDir);
    expect(parsed.manuscript.id).toBe("hello");
    expect(parsed.assets.map((asset) => asset.origin)).toEqual(["article", "remote"]);
    expect(parsed.diagnostics).toEqual([]);
  });

  it("rejects raw HTML and paths outside the project", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-markdown-"));
    const articleDir = join(root, "content", "bad");
    await mkdir(articleDir, { recursive: true });
    await writeFile(join(articleDir, "index.md"), "<div>bad</div>\n\n![](../../../secret.png)\n");
    const parsed = await parseArticle(root, articleDir);
    expect(parsed.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      "RAW_HTML_NOT_ALLOWED",
      "ASSET_OUTSIDE_PROJECT",
    ]);
  });
});
