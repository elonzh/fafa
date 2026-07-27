import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  deepestProjectRoot,
  draftPlanSummary,
  injectPreviewCsp,
  isPathInside,
  setFrontmatterCodeTheme,
  setFrontmatterImageCaption,
  setFrontmatterTheme,
} from "../src/model.js";

describe("VS Code extension helpers", () => {
  it("selects the deepest content library for a file", () => {
    const parent = resolve("/workspace/content");
    const nested = resolve("/workspace/content/special");
    expect(deepestProjectRoot([parent, nested], resolve(nested, "article.md"))).toBe(nested);
    expect(deepestProjectRoot([parent], resolve("/workspace/content-other/article.md"))).toBeUndefined();
  });

  it("checks project path boundaries", () => {
    expect(isPathInside("/workspace/fafa", "/workspace/fafa/content/a.md")).toBe(true);
    expect(isPathInside("/workspace/fafa", "/workspace/fafa-copy/content/a.md")).toBe(false);
  });

  it("adds a script-free Content Security Policy to preview HTML", () => {
    const html = injectPreviewCsp(
      "<html><head><title>x</title></head><body>x</body></html>",
      "vscode-webview:",
    );
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("img-src vscode-webview: data:");
    expect(html).toContain("base-uri 'none'");
    expect(html).toContain("form-action 'none'");
    expect(html).not.toContain("script-src");
    expect(html.indexOf("Content-Security-Policy")).toBeLessThan(html.indexOf("<title>"));
  });

  it("allows only the nonce-bearing preview script when scripts are enabled", () => {
    const html = injectPreviewCsp("<html><head></head><body></body></html>", "vscode-webview:", "abc123");
    expect(html).toContain("script-src 'nonce-abc123'");
    expect(html).not.toContain("script-src 'unsafe-inline'");
  });

  it("records a selected theme in front matter without rewriting other fields", () => {
    const original = "---\ntitle: 文章\n# 保留注释\ntheme: default\ncomments:\n  open: false\n---\n# 正文\n";
    expect(setFrontmatterTheme(original, "themes/brand.css")).toBe(
      '---\ntitle: 文章\n# 保留注释\ntheme: "themes/brand.css"\ncomments:\n  open: false\n---\n# 正文\n',
    );
  });

  it("adds a missing theme field using the document line ending", () => {
    expect(setFrontmatterTheme("---\r\ntitle: Test\r\n---\r\nBody\r\n", "warm")).toBe(
      '---\r\ntitle: Test\r\ntheme: "warm"\r\n---\r\nBody\r\n',
    );
  });

  it("records a selected Shiki code theme without changing the article theme", () => {
    const original = "---\ntitle: 文章\ntheme: warm\ncodeTheme: github-light\n---\n# 正文\n";
    expect(setFrontmatterCodeTheme(original, "nord")).toBe(
      '---\ntitle: 文章\ntheme: warm\ncodeTheme: "nord"\n---\n# 正文\n',
    );
  });

  it("records a selected image caption mode without changing other style fields", () => {
    const original = "---\ntitle: 文章\ntheme: warm\ncodeTheme: nord\nimageCaption: none\n---\n# 正文\n";
    expect(setFrontmatterImageCaption(original, "alt-first")).toBe(
      '---\ntitle: 文章\ntheme: warm\ncodeTheme: nord\nimageCaption: "alt-first"\n---\n# 正文\n',
    );
  });

  it("describes a dry-run plan without implying publication", () => {
    expect(
      draftPlanSummary({
        articleId: "hello",
        accountId: "main",
        buildHash: "hash",
        action: "update",
        uploads: 2,
        reusedUploads: 3,
        diagnostics: [],
      }),
    ).toBe("更新草稿；上传 2 个素材，复用 3 个素材");
  });
});
