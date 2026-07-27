import { describe, expect, it } from "vitest";
import { createVscodeTranslator, resolveVscodeLocale } from "../i18n.js";

describe("VS Code translations", () => {
  it("follows the VS Code display language", () => {
    expect(resolveVscodeLocale("zh-cn")).toBe("zh-CN");
    expect(resolveVscodeLocale("en-US")).toBe("en");
    expect(createVscodeTranslator("en")("preview.push")).toBe("Sync to WeChat drafts");
    expect(createVscodeTranslator("zh-CN")("preview.push")).toBe("同步到公众号草稿");
  });

  it("localizes the export flow and browser recovery actions", () => {
    const en = createVscodeTranslator("en");
    const zh = createVscodeTranslator("zh-CN");

    expect(en("export.pickFormat")).toBe("Select an export format");
    expect(en("export.installBrowser")).toBe("Install FaFa Browser");
    expect(en("export.configureBrowser")).toBe("Configure Browser Path");
    expect(zh("export.pickFormat")).toBe("选择导出格式");
    expect(zh("export.installBrowser")).toBe("安装 FaFa 浏览器");
    expect(zh("export.configureBrowser")).toBe("配置浏览器路径");
  });
});
