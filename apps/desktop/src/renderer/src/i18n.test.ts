import { describe, expect, it } from "vitest";
import { desktopTranslator, operationStatusLabel, operationTypeLabel } from "./i18n.js";

describe("desktop translations", () => {
  it("provides equivalent English and Chinese interface messages", () => {
    expect(desktopTranslator("en")("welcome.title")).toBe("Open a library to start writing");
    expect(desktopTranslator("zh-CN")("welcome.title")).toBe("打开内容库开始写作");
  });

  it("localizes operation labels without changing unknown protocol values", () => {
    const t = desktopTranslator("en");
    expect(operationTypeLabel("draft.push", t)).toBe("Draft delivery");
    expect(operationTypeLabel("custom.operation", t)).toBe("custom.operation");
    expect(operationStatusLabel("succeeded", t)).toBe("Succeeded");
  });
});
