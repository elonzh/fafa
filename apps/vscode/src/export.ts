import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { ExportFormat } from "@fafa/exporter";
import type { VscodeTranslator } from "./i18n.js";
import type { ArticleTarget } from "./model.js";

export interface ExportQuickPickItem {
  format: ExportFormat;
  label: string;
  description: string;
}

export interface ExportActionResult {
  status: "success" | "cancelled";
  message: string;
}

interface ExportedBytes {
  bytes: Uint8Array;
}

export interface ExportCoordinatorDependencies<Target, Destination, Exported extends ExportedBytes> {
  cancelledMessage: string;
  selectFormat(target: Target): PromiseLike<ExportQuickPickItem | undefined>;
  selectDestination(target: Target, selected: ExportQuickPickItem): PromiseLike<Destination | undefined>;
  exportArticle(target: Target, selected: ExportQuickPickItem): PromiseLike<Exported>;
  write(destination: Destination, bytes: Uint8Array): PromiseLike<void>;
  successMessage(target: Target, destination: Destination, exported: Exported): string;
  recordSuccess(
    target: Target,
    destination: Destination,
    exported: Exported,
    message: string,
  ): PromiseLike<void> | void;
  isMissingBrowser(error: unknown): boolean;
  recoverMissingBrowser(error: unknown): PromiseLike<void>;
}

export function createExportCoordinator<Target, Destination, Exported extends ExportedBytes>(
  dependencies: ExportCoordinatorDependencies<Target, Destination, Exported>,
): (target: Target) => Promise<ExportActionResult> {
  return async (target) => {
    const selected = await dependencies.selectFormat(target);
    if (!selected) {
      return { status: "cancelled", message: dependencies.cancelledMessage };
    }
    const destination = await dependencies.selectDestination(target, selected);
    if (!destination) {
      return { status: "cancelled", message: dependencies.cancelledMessage };
    }

    try {
      const exported = await dependencies.exportArticle(target, selected);
      await dependencies.write(destination, exported.bytes);
      const message = dependencies.successMessage(target, destination, exported);
      await dependencies.recordSuccess(target, destination, exported, message);
      return { status: "success", message };
    } catch (error) {
      if (dependencies.isMissingBrowser(error)) {
        await dependencies.recoverMissingBrowser(error);
      }
      throw error;
    }
  };
}

export function exportDestinationLabel(destination: {
  scheme: string;
  fsPath: string;
  toString(): string;
}): string {
  return destination.scheme === "file" ? destination.fsPath : destination.toString();
}

export function exportQuickPickItems(t: VscodeTranslator): ExportQuickPickItem[] {
  return [
    {
      format: "html",
      label: t("export.formatHtml"),
      description: t("export.descriptionHtml"),
    },
    {
      format: "pdf",
      label: t("export.formatPdf"),
      description: t("export.descriptionPdf"),
    },
    {
      format: "png",
      label: t("export.formatPng"),
      description: t("export.descriptionPng"),
    },
  ];
}

export function exportFilename(articleId: string, format: ExportFormat): string {
  let stem = articleId
    .normalize("NFC")
    .replaceAll(/[\p{Cc}<>:"/\\|?*]+/gu, "-")
    .replace(/[. ]+$/gu, "");
  if (!stem || stem === "." || stem === "..") stem = "article";
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(stem)) stem = `_${stem}`;
  return `${stem}.${format}`;
}

export function defaultExportUri(target: ArticleTarget, format: ExportFormat): URL {
  return pathToFileURL(
    join(target.root, dirname(target.articlePath), exportFilename(target.articleId, format)),
  );
}
