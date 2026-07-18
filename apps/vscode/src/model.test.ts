import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { deepestProjectRoot, draftPlanSummary, injectPreviewCsp, isPathInside } from "./model.js";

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
