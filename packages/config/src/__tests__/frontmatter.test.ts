import { mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  clearArticleFrontmatterField,
  setArticleFrontmatterField,
  updateArticleFrontmatterFile,
} from "../index";

describe("article frontmatter helpers", () => {
  it("sets, replaces, and clears style fields while preserving markdown body", () => {
    const source = "---\ntitle: 测试文章\n---\n\n# 标题\n\n正文内容。\n";
    const withTheme = setArticleFrontmatterField(source, "theme", "green");
    expect(withTheme).toContain('theme: "green"\n---');

    const replaced = setArticleFrontmatterField(withTheme, "theme", "official");
    expect(replaced).toContain('theme: "official"\n---');
    expect(replaced).not.toContain('"green"');

    const withCode = setArticleFrontmatterField(replaced, "codeTheme", "nord");
    expect(withCode).toContain('codeTheme: "nord"\n---');

    const cleared = clearArticleFrontmatterField(withCode, "theme");
    expect(cleared).not.toContain("theme:");
    expect(cleared).toContain('codeTheme: "nord"');
    expect(cleared).toContain("# 标题\n\n正文内容。\n");
  });

  it("atomically updates a markdown file inside the project and rejects escapes", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-fm-root-"));
    const outside = await mkdtemp(join(tmpdir(), "fafa-fm-outside-"));
    const articlePath = join(root, "post.md");
    const outsideFile = join(outside, "secret.md");
    await writeFile(articlePath, "---\ntitle: Hello\n---\n\nBody\n", "utf8");
    await writeFile(outsideFile, "---\ntitle: Outside\n---\n\nSecret\n", "utf8");

    const updated = await updateArticleFrontmatterFile(root, "post.md", "imageCaption", "alt-first");
    expect(updated.changed).toBe(true);
    expect(await readFile(articlePath, "utf8")).toContain('imageCaption: "alt-first"');

    const cleared = await updateArticleFrontmatterFile(root, "post.md", "imageCaption", null);
    expect(cleared.changed).toBe(true);
    expect(await readFile(articlePath, "utf8")).not.toContain("imageCaption:");

    await expect(updateArticleFrontmatterFile(root, "../outside.md", "theme", "green")).rejects.toThrow(
      "escapes project root",
    );

    if (process.platform !== "win32") {
      await symlink(outsideFile, join(root, "linked.md"));
      await expect(updateArticleFrontmatterFile(root, "linked.md", "theme", "green")).rejects.toThrow(
        "escapes project root",
      );
    }
  });
});
