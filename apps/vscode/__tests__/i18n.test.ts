import { describe, expect, it } from "vitest";
import { createVscodeTranslator, resolveVscodeLocale } from "../src/i18n.js";

describe("VS Code translations", () => {
  it("follows the VS Code display language", () => {
    expect(resolveVscodeLocale("zh-cn")).toBe("zh-CN");
    expect(resolveVscodeLocale("en-US")).toBe("en");
    expect(createVscodeTranslator("en")("preview.push")).toBe("Sync to WeChat drafts");
    expect(createVscodeTranslator("zh-CN")("preview.push")).toBe("同步到公众号草稿");
  });
});
