import { describe, expect, it } from "vitest";
import { exportFilename, safeFilename } from "../filename.js";

describe("export filenames", () => {
  it("preserves distinct normalized Unicode article IDs", () => {
    expect(exportFilename("文章/公众号文章", "pdf")).toBe("文章-公众号文章.pdf");
    expect(exportFilename("文章/另一篇", "pdf")).toBe("文章-另一篇.pdf");
    expect(exportFilename("Cafe\u0301", "html")).toBe("Café.html");
  });

  it("adds a stable suffix only for night exports", () => {
    expect(exportFilename("weekly", "png", "day")).toBe("weekly.png");
    expect(exportFilename("weekly", "png", "night")).toBe("weekly-night.png");
  });

  it.each([
    ["CON. ", "_CON"],
    ["aux.txt", "_aux.txt"],
    ["LPT9", "_LPT9"],
  ])("guards the Windows-reserved stem %s", (input, expected) => {
    expect(safeFilename(input)).toBe(expected);
  });

  it("replaces control and cross-platform forbidden characters", () => {
    expect(safeFilename('weekly\u0000<>:"/\\|?*report')).toBe("weekly-report");
  });

  it.each(["", ".", "..", " . "])("falls back for an empty filename stem %j", (input) => {
    expect(safeFilename(input)).toBe("article");
  });

  it("truncates long Unicode stems safely within cross-platform UTF-8 byte limits with a stable hash", () => {
    const longA = `${"测".repeat(100)}A`;
    const longB = `${"测".repeat(100)}B`;
    const fileA = exportFilename(longA, "png", "night");
    const fileB = exportFilename(longB, "png", "night");
    expect(Buffer.byteLength(fileA, "utf8")).toBeLessThanOrEqual(200);
    expect(Buffer.byteLength(fileB, "utf8")).toBeLessThanOrEqual(200);
    expect(fileA).not.toBe(fileB);
  });
});
