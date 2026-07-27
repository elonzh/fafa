import { describe, expect, it } from "vitest";
import { createCliTranslator, languageFromArgv, resolveCliLocale } from "../src/i18n.js";

describe("CLI translations", () => {
  it("normalizes supported languages and rejects unsupported explicit values", () => {
    expect(resolveCliLocale("en-US", "zh-CN")).toBe("en");
    expect(resolveCliLocale("zh_CN.UTF-8", "en")).toBe("zh-CN");
    expect(() => resolveCliLocale("fr", "en")).toThrow("Unsupported language");
  });

  it("provides localized CLI copy without changing protocol identifiers", () => {
    expect(createCliTranslator("en")("app.description")).toBe(
      "FaFa local-first content rendering and platform draft delivery",
    );
    expect(createCliTranslator("zh-CN")("app.description")).toBe("FaFa 本地优先内容渲染与平台草稿投递工具");
  });

  it("reads both supported global language option forms", () => {
    expect(languageFromArgv(["node", "fafa", "--language", "zh-CN", "articles"])).toBe("zh-CN");
    expect(languageFromArgv(["node", "fafa", "--language=en", "articles"])).toBe("en");
    expect(languageFromArgv(["node", "fafa", "articles"])).toBeUndefined();
  });
});
