import { describe, expect, it } from "vitest";
import { createTranslator, formatMessage, localeFromEnvironment, normalizeLocale } from "../index.js";

describe("i18n", () => {
  it("normalizes Chinese locale variants and defaults to Simplified Chinese", () => {
    expect(normalizeLocale("zh_CN.UTF-8")).toBe("zh-CN");
    expect(normalizeLocale("zh-Hant")).toBe("zh-CN");
    expect(normalizeLocale("en-US")).toBe("en");
    expect(normalizeLocale(undefined)).toBe("zh-CN");
    expect(localeFromEnvironment({})).toBe("zh-CN");
  });

  it("prefers the explicit FaFa language environment variable", () => {
    expect(localeFromEnvironment({ FAFA_LANGUAGE: "en", LANG: "zh_CN.UTF-8" })).toBe("en");
    expect(localeFromEnvironment({ LC_ALL: "zh_CN.UTF-8", LANG: "en_US.UTF-8" })).toBe("zh-CN");
  });

  it("formats translated messages without dropping unknown placeholders", () => {
    expect(formatMessage("Hello {name}: {missing}", { name: "FaFa" })).toBe("Hello FaFa: {missing}");
    const t = createTranslator("zh-CN", {
      en: { greeting: "Hello {name}" },
      "zh-CN": { greeting: "你好，{name}" },
    });
    expect(t("greeting", { name: "FaFa" })).toBe("你好，FaFa");
  });
});
