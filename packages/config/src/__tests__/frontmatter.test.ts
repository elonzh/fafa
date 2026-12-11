import { mkdir, mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import matter from "gray-matter";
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
    expect(matter(withTheme).data).toMatchObject({ title: "测试文章", theme: "green" });

    const replaced = setArticleFrontmatterField(withTheme, "theme", "official");
    expect(matter(replaced).data).toMatchObject({ title: "测试文章", theme: "official" });
    expect(replaced).not.toContain("green");

    const withCode = setArticleFrontmatterField(replaced, "codeTheme", "nord");
    expect(matter(withCode).data).toMatchObject({
      title: "测试文章",
      theme: "official",
      codeTheme: "nord",
    });

    const cleared = clearArticleFrontmatterField(withCode, "theme");
    expect(matter(cleared).data).not.toHaveProperty("theme");
    expect(matter(cleared).data).toMatchObject({ title: "测试文章", codeTheme: "nord" });
    expect(cleared).toContain("# 标题\n\n正文内容。\n");
  });

  it("cleanly replaces and clears multiline YAML block scalars, quoted keys, comments, and CRLF", () => {
    const multiline = [
      "---",
      "# author comment",
      'title: "测试"',
      '"theme": >-',
      "  themes/custom.css",
      "codeTheme: |-",
      "  github-light",
      "---",
      "",
      "Body paragraph.",
      "",
    ].join("\r\n");

    const updated = setArticleFrontmatterField(multiline, "theme", "warm");
    expect(matter(updated).data).toMatchObject({
      title: "测试",
      theme: "warm",
      codeTheme: "github-light",
    });
    expect(updated).toContain("# author comment");
    expect(updated).toContain("Body paragraph.\r\n");
    expect(updated).not.toContain("themes/custom.css");

    const cleared = clearArticleFrontmatterField(updated, "codeTheme");
    expect(matter(cleared).data).not.toHaveProperty("codeTheme");
    expect(matter(cleared).data).toMatchObject({ title: "测试", theme: "warm" });
  });

  it("atomically updates a markdown file inside the project, allows ..prefix dirs, and rejects escapes", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-fm-root-"));
    const outside = await mkdtemp(join(tmpdir(), "fafa-fm-outside-"));
    const articlePath = join(root, "post.md");
    const outsideFile = join(outside, "secret.md");
    await writeFile(articlePath, "---\ntitle: Hello\n---\n\nBody\n", "utf8");
    await writeFile(outsideFile, "---\ntitle: Outside\n---\n\nSecret\n", "utf8");

    const updated = await updateArticleFrontmatterFile(root, "post.md", "imageCaption", "alt-first");
    expect(updated.changed).toBe(true);
    expect(matter(await readFile(articlePath, "utf8")).data).toMatchObject({
      title: "Hello",
      imageCaption: "alt-first",
    });

    const cleared = await updateArticleFrontmatterFile(root, "post.md", "imageCaption", null);
    expect(cleared.changed).toBe(true);
    expect(matter(await readFile(articlePath, "utf8")).data).not.toHaveProperty("imageCaption");

    // A folder legitimately named "..notes" inside projectRoot must not be treated as parent escape.
    await mkdir(join(root, "..notes"), { recursive: true });
    await writeFile(join(root, "..notes", "ok.md"), "---\ntitle: Valid\n---\n\nBody\n", "utf8");
    const dotPrefixed = await updateArticleFrontmatterFile(root, "..notes/ok.md", "theme", "green");
    expect(dotPrefixed.changed).toBe(true);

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
