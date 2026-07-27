import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createExportCoordinator,
  defaultExportUri,
  exportDestinationLabel,
  exportFilename,
  exportQuickPickItems,
} from "../export.js";
import { createVscodeTranslator } from "../i18n.js";

describe("VS Code article export", () => {
  it("uses localized labels while keeping stable format identifiers", () => {
    expect(exportQuickPickItems(createVscodeTranslator("en"))).toEqual([
      {
        format: "html",
        label: "HTML document",
        description: "Works without a browser",
      },
      {
        format: "pdf",
        label: "PDF document (A4)",
        description: "Requires Chrome, Edge, or the FaFa browser runtime",
      },
      {
        format: "png",
        label: "PNG long image",
        description: "390 CSS px wide by default; requires a browser",
      },
    ]);
    expect(
      exportQuickPickItems(createVscodeTranslator("zh-CN")).map(({ format, label }) => ({
        format,
        label,
      })),
    ).toEqual([
      { format: "html", label: "HTML 文档" },
      { format: "pdf", label: "PDF 文档（A4）" },
      { format: "png", label: "PNG 长图" },
    ]);
  });

  it("uses a safe article ID and the selected extension", () => {
    expect(exportFilename("weekly report/七月", "html")).toBe("weekly report-七月.html");
    expect(exportFilename("weekly report/七月", "pdf")).toBe("weekly report-七月.pdf");
    expect(exportFilename("weekly report/七月", "png")).toBe("weekly report-七月.png");
  });

  it("preserves distinct Unicode article IDs and guards Windows-reserved names", () => {
    expect(exportFilename("文章/公众号文章", "pdf")).toBe("文章-公众号文章.pdf");
    expect(exportFilename("文章/另一篇", "pdf")).toBe("文章-另一篇.pdf");
    expect(exportFilename("CON. ", "png")).toBe("_CON.png");
  });

  it("defaults the save location to the source article directory", () => {
    const root = resolve("fixtures", "project");
    const uri = defaultExportUri(
      {
        kind: "article",
        root,
        articlePath: join("content", "guides", "source.md"),
        articleId: "stable-article-id",
        name: "Article",
      },
      "pdf",
    );

    expect(fileURLToPath(uri)).toBe(join(root, "content", "guides", "stable-article-id.pdf"));
  });

  it("keeps preview cancellation distinct while propagating real export failures", async () => {
    const cancelled = { status: "cancelled", message: "Export cancelled" } as const;
    const cancellationCoordinator = createExportCoordinator(async () => cancelled);

    await expect(cancellationCoordinator({ articleId: "article" })).resolves.toEqual(cancelled);

    const failure = new Error("write failed");
    const failureCoordinator = createExportCoordinator(async () => {
      throw failure;
    });
    await expect(failureCoordinator({ articleId: "article" })).rejects.toBe(failure);
  });

  it("uses fsPath only for file destinations", () => {
    expect(
      exportDestinationLabel({
        scheme: "file",
        fsPath: "/workspace/article.pdf",
        toString: () => "file:///workspace/article.pdf",
      }),
    ).toBe("/workspace/article.pdf");
    expect(
      exportDestinationLabel({
        scheme: "vscode-remote",
        fsPath: "/workspace/article.pdf",
        toString: () => "vscode-remote://ssh-remote+host/workspace/article.pdf",
      }),
    ).toBe("vscode-remote://ssh-remote+host/workspace/article.pdf");
  });
});
