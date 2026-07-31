import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createExportCoordinator,
  defaultExportUri,
  exportAppearanceQuickPickItems,
  exportDestinationLabel,
  exportFilename,
  exportQuickPickItems,
} from "../export.js";
import { createVscodeTranslator } from "../i18n.js";

const CANCELLED_RECOVERY = {
  status: "cancelled" as const,
  message: "Export cancelled",
};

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
    expect(exportAppearanceQuickPickItems(createVscodeTranslator("en"))).toEqual([
      {
        appearance: "day",
        label: "Day",
        description: "Light export canvas",
      },
      {
        appearance: "night",
        label: "Night",
        description: "Dark canvas with the original article colors",
      },
    ]);
    expect(
      exportAppearanceQuickPickItems(createVscodeTranslator("zh-CN")).map(({ appearance, label }) => ({
        appearance,
        label,
      })),
    ).toEqual([
      { appearance: "day", label: "日间" },
      { appearance: "night", label: "夜间" },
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
      "night",
    );

    expect(fileURLToPath(uri)).toBe(join(root, "content", "guides", "stable-article-id-night.pdf"));
  });

  it("returns explicit cancellation when format selection is closed", async () => {
    const calls: string[] = [];
    const coordinator = createExportCoordinator({
      cancelledMessage: "Export cancelled",
      selectFormat: async () => {
        calls.push("select-format");
        return undefined;
      },
      selectDestination: async () => {
        calls.push("select-destination");
        return { uri: "file:///article.pdf" };
      },
      exportArticle: async () => {
        calls.push("export");
        return { bytes: new Uint8Array([1]) };
      },
      write: async () => {
        calls.push("write");
      },
      successMessage: () => "Exported",
      recordSuccess: () => {
        calls.push("record-success");
      },
      isMissingBrowser: () => false,
      recoverMissingBrowser: async () => {
        calls.push("recover-browser");
        return CANCELLED_RECOVERY;
      },
    });

    await expect(coordinator({ articleId: "article" })).resolves.toEqual({
      status: "cancelled",
      message: "Export cancelled",
    });
    expect(calls).toEqual(["select-format"]);
  });

  it("returns explicit cancellation when save selection is closed", async () => {
    const calls: string[] = [];
    const coordinator = createExportCoordinator({
      cancelledMessage: "Export cancelled",
      selectFormat: async () => {
        calls.push("select-format");
        return { format: "pdf" as const, label: "PDF", description: "PDF export" };
      },
      selectDestination: async () => {
        calls.push("select-destination");
        return undefined;
      },
      exportArticle: async () => {
        calls.push("export");
        return { bytes: new Uint8Array([1]) };
      },
      write: async () => {
        calls.push("write");
      },
      successMessage: () => "Exported",
      recordSuccess: () => {
        calls.push("record-success");
      },
      isMissingBrowser: () => false,
      recoverMissingBrowser: async () => {
        calls.push("recover-browser");
        return CANCELLED_RECOVERY;
      },
    });

    await expect(coordinator({ articleId: "article" })).resolves.toEqual({
      status: "cancelled",
      message: "Export cancelled",
    });
    expect(calls).toEqual(["select-format", "select-destination"]);
  });

  it("propagates a shared export rejection without writing", async () => {
    const calls: string[] = [];
    const failure = new Error("render failed");
    const coordinator = createExportCoordinator({
      cancelledMessage: "Export cancelled",
      selectFormat: async () => {
        calls.push("select-format");
        return { format: "pdf" as const, label: "PDF", description: "PDF export" };
      },
      selectDestination: async () => {
        calls.push("select-destination");
        return { uri: "file:///article.pdf" };
      },
      exportArticle: async () => {
        calls.push("export");
        throw failure;
      },
      write: async () => {
        calls.push("write");
      },
      successMessage: () => "Exported",
      recordSuccess: () => {
        calls.push("record-success");
      },
      isMissingBrowser: () => false,
      recoverMissingBrowser: async () => {
        calls.push("recover-browser");
        return CANCELLED_RECOVERY;
      },
    });

    await expect(coordinator({ articleId: "article" })).rejects.toBe(failure);
    expect(calls).toEqual(["select-format", "select-destination", "export"]);
  });

  it("propagates a write rejection without reporting success", async () => {
    const calls: string[] = [];
    const failure = new Error("write failed");
    const coordinator = createExportCoordinator({
      cancelledMessage: "Export cancelled",
      selectFormat: async () => {
        calls.push("select-format");
        return { format: "pdf" as const, label: "PDF", description: "PDF export" };
      },
      selectDestination: async () => {
        calls.push("select-destination");
        return { uri: "file:///article.pdf" };
      },
      exportArticle: async () => {
        calls.push("export");
        return { bytes: new Uint8Array([1, 2, 3]) };
      },
      write: async () => {
        calls.push("write");
        throw failure;
      },
      successMessage: () => "Exported",
      recordSuccess: () => {
        calls.push("record-success");
      },
      isMissingBrowser: () => false,
      recoverMissingBrowser: async () => {
        calls.push("recover-browser");
        return CANCELLED_RECOVERY;
      },
    });

    await expect(coordinator({ articleId: "article" })).rejects.toBe(failure);
    expect(calls).toEqual(["select-format", "select-destination", "export", "write"]);
  });

  it("returns an explicit retry state after browser recovery without rethrowing the stale error", async () => {
    const calls: string[] = [];
    const failure = Object.assign(new Error("browser missing"), { code: "BROWSER_NOT_FOUND" });
    const recovery = {
      status: "needsRetry" as const,
      message: "Browser is ready; run export again",
    };
    const coordinator = createExportCoordinator({
      cancelledMessage: "Export cancelled",
      selectFormat: async () => {
        calls.push("select-format");
        return { format: "png" as const, label: "PNG", description: "PNG export" };
      },
      selectDestination: async () => {
        calls.push("select-destination");
        return { uri: "file:///article.png" };
      },
      exportArticle: async () => {
        calls.push("export");
        throw failure;
      },
      write: async () => {
        calls.push("write");
      },
      successMessage: () => "Exported",
      recordSuccess: () => {
        calls.push("record-success");
      },
      isMissingBrowser: (error) =>
        error instanceof Error && "code" in error && error.code === "BROWSER_NOT_FOUND",
      recoverMissingBrowser: async () => {
        calls.push("recover-browser");
        return recovery;
      },
    });

    await expect(coordinator({ articleId: "article" })).resolves.toEqual(recovery);
    expect(calls).toEqual(["select-format", "select-destination", "export", "recover-browser"]);
  });

  it("propagates a browser recovery failure instead of the stale missing-browser error", async () => {
    const missingBrowser = Object.assign(new Error("browser missing"), { code: "BROWSER_NOT_FOUND" });
    const recoveryFailure = new Error("browser installation failed");
    const coordinator = createExportCoordinator({
      cancelledMessage: "Export cancelled",
      selectFormat: async () => ({
        format: "png" as const,
        label: "PNG",
        description: "PNG export",
      }),
      selectDestination: async () => ({ uri: "file:///article.png" }),
      exportArticle: async () => {
        throw missingBrowser;
      },
      write: async () => undefined,
      successMessage: () => "Exported",
      recordSuccess: () => undefined,
      isMissingBrowser: (error) => error === missingBrowser,
      recoverMissingBrowser: async () => {
        throw recoveryFailure;
      },
    });

    await expect(coordinator({ articleId: "article" })).rejects.toBe(recoveryFailure);
  });

  it("runs selection, export, write, and success recording in order", async () => {
    const calls: string[] = [];
    const target = { articleId: "article" };
    const destination = { uri: "vscode-remote://host/article.pdf" };
    const exported = { bytes: new Uint8Array([1, 2, 3]), buildHash: "build-hash" };
    let writtenDestination: typeof destination | undefined;
    let writtenBytes: Uint8Array | undefined;
    const coordinator = createExportCoordinator({
      cancelledMessage: "Export cancelled",
      selectFormat: async (actualTarget) => {
        expect(actualTarget).toBe(target);
        calls.push("select-format");
        return { format: "pdf" as const, label: "PDF", description: "PDF export" };
      },
      selectAppearance: async (actualTarget, selected, suggested) => {
        expect(actualTarget).toBe(target);
        expect(selected.format).toBe("pdf");
        expect(suggested).toBe("night");
        calls.push("select-appearance");
        return "night" as const;
      },
      selectDestination: async (actualTarget, selected, appearance) => {
        expect(actualTarget).toBe(target);
        expect(selected.format).toBe("pdf");
        expect(appearance).toBe("night");
        calls.push("select-destination");
        return destination;
      },
      exportArticle: async (actualTarget, selected, appearance) => {
        expect(actualTarget).toBe(target);
        expect(selected.format).toBe("pdf");
        expect(appearance).toBe("night");
        calls.push("export");
        return exported;
      },
      write: async (actualDestination, bytes) => {
        calls.push("write");
        writtenDestination = actualDestination;
        writtenBytes = bytes;
      },
      successMessage: (actualTarget, actualDestination, actualExport) => {
        expect(actualTarget).toBe(target);
        expect(actualDestination).toBe(destination);
        expect(actualExport).toBe(exported);
        calls.push("success-message");
        return "Exported article";
      },
      recordSuccess: async (actualTarget, actualDestination, actualExport, message) => {
        expect(actualTarget).toBe(target);
        expect(actualDestination).toBe(destination);
        expect(actualExport).toBe(exported);
        expect(message).toBe("Exported article");
        calls.push("record-success");
      },
      isMissingBrowser: () => false,
      recoverMissingBrowser: async () => {
        calls.push("recover-browser");
        return CANCELLED_RECOVERY;
      },
    });

    await expect(coordinator(target, "night")).resolves.toEqual({
      status: "success",
      message: "Exported article",
    });
    expect(writtenDestination).toBe(destination);
    expect(writtenBytes).toBe(exported.bytes);
    expect(calls).toEqual([
      "select-format",
      "select-appearance",
      "select-destination",
      "export",
      "write",
      "success-message",
      "record-success",
    ]);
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
