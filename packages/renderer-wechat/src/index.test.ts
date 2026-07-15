import type { ParsedArticle } from "@fafa/markdown";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { describe, expect, it } from "vitest";
import { renderWechatArticle, validateWechatHtml } from "./index";

function article(markdown: string): ParsedArticle {
  return {
    manuscript: {
      id: "hello",
      projectRoot: "/project",
      articleDir: "/project/content/hello",
      sourcePath: "/project/content/hello/index.md",
      markdown,
      frontmatter: {},
    },
    tree: unified().use(remarkParse).parse(markdown),
    assets: [],
    diagnostics: [],
  };
}

const variant = {
  platform: "wechat" as const,
  accountId: "main",
  title: "Hello",
  comments: { open: false, fansOnly: false },
};

describe("wechat renderer", () => {
  it("renders deterministic inline HTML", () => {
    const result = renderWechatArticle(article("## Hello\n\nA **strong** paragraph."), variant);
    expect(result.html).toContain('<span leaf="">Hello</span>');
    expect(result.html).toContain("border-left:4px solid #2563eb");
    expect(result.diagnostics).toEqual([]);
  });

  it("detects final unresolved assets", () => {
    expect(validateWechatHtml('<p><span leaf="">x</span><img src="asset://x"></p>', true)).toMatchObject([
      { code: "WECHAT_UNRESOLVED_ASSET", severity: "error" },
    ]);
  });

  it("includes resolved asset hashes in the build identity", () => {
    const parsed = article("Hello");
    const first = renderWechatArticle(parsed, variant, new Map(), false, new Map([["cover", "hash-a"]]));
    const second = renderWechatArticle(parsed, variant, new Map(), false, new Map([["cover", "hash-b"]]));
    expect(first.buildHash).not.toBe(second.buildHash);
  });
});
