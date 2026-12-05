import { describe, expect, it } from "vitest";
import { buildArticleTree, filterArticles } from "../tree";

describe("article tree", () => {
  it("groups articles by folders and collapses single-child directory chains", () => {
    const tree = buildArticleTree([
      {
        id: "post-a",
        name: "业委会到底是什么？",
        path: "云靖花园/微信公众号/文章/业委会/业委会到底是什么.md",
      },
      {
        id: "post-b",
        name: "五级物业服务标准",
        path: "云靖花园/微信公众号/文章/物业/五级物业服务标准.md",
      },
      {
        id: "root-post",
        name: "根目录文章",
        path: "根目录文章.md",
      },
    ]);

    expect(tree).toHaveLength(2);
    expect(tree[0]).toMatchObject({
      kind: "folder",
      label: "云靖花园/微信公众号/文章",
      count: 2,
    });
    expect(tree[1]).toMatchObject({
      kind: "article",
      key: "根目录文章.md",
    });
  });

  it("filters articles by title, path, or id case-insensitively", () => {
    const articles = [
      { id: "alpha-post", name: "公众号排版指南", path: "content/alpha.md" },
      { id: "beta-post", name: "Mermaid 流程图", path: "notes/beta.md" },
    ];
    expect(filterArticles(articles, "")).toHaveLength(2);
    expect(filterArticles(articles, "mermaid")).toEqual([articles[1]]);
    expect(filterArticles(articles, "content/")).toEqual([articles[0]]);
    expect(filterArticles(articles, "ALPHA-POST")).toEqual([articles[0]]);
  });
});
