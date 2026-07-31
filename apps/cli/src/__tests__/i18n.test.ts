import { describe, expect, it } from "vitest";
import { createCliTranslator, languageFromArgv, resolveCliLocale } from "../i18n.js";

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

  it("provides bilingual export and browser management copy", () => {
    expect(createCliTranslator("en")("export.description")).toBe("export an article as HTML, PDF, or PNG");
    expect(createCliTranslator("zh-CN")("export.description")).toBe("将文章导出为 HTML、PDF 或 PNG");
    expect(createCliTranslator("en")("export.appearance")).toBe("export appearance: day or night");
    expect(createCliTranslator("zh-CN")("export.appearance")).toBe("导出显示模式：day 或 night");
    expect(
      createCliTranslator("en")("export.appearanceError", {
        appearance: "dusk",
      }),
    ).toBe("Unsupported export appearance: dusk. Use day or night.");
    expect(
      createCliTranslator("zh-CN")("export.appearanceError", {
        appearance: "dusk",
      }),
    ).toBe("不支持导出显示模式 dusk，请使用 day 或 night。");
    expect(createCliTranslator("en")("browser.install.description")).toBe(
      "install the managed export browser",
    );
    expect(createCliTranslator("zh-CN")("browser.install.description")).toBe("安装受管理的导出浏览器");
  });

  it("reads both supported global language option forms", () => {
    expect(languageFromArgv(["node", "fafa", "--language", "zh-CN", "articles"])).toBe("zh-CN");
    expect(languageFromArgv(["node", "fafa", "--language=en", "articles"])).toBe("en");
    expect(languageFromArgv(["node", "fafa", "articles"])).toBeUndefined();
  });
});
