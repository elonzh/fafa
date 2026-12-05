import { describe, expect, it } from "vitest";
import { WEB_MESSAGES, createWebTranslator } from "../i18n";

describe("web workbench i18n", () => {
  it("keeps zh-CN and en message catalogs in sync", () => {
    const zhKeys = Object.keys(WEB_MESSAGES["zh-CN"]).sort();
    const enKeys = Object.keys(WEB_MESSAGES.en).sort();
    expect(enKeys).toEqual(zhKeys);
  });

  it("defaults to zh-CN and interpolates placeholders in both locales", () => {
    const zh = createWebTranslator("zh-CN");
    const en = createWebTranslator("en");
    expect(zh("article.count", { count: 7 })).toBe("7 篇");
    expect(en("article.count", { count: 7 })).toBe("7 articles");
    expect(zh("draft.boundary")).toContain("草稿箱");
    expect(en("draft.boundary")).toContain("draft box");
  });
});
