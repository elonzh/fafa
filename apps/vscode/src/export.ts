import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { type ExportAppearance, type ExportFormat, exportFilename } from "@fafa/exporter";
import type { VscodeTranslator } from "./i18n.js";
import type { ArticleTarget } from "./model.js";

export { exportFilename } from "@fafa/exporter";

export interface ExportQuickPickItem {
  format: ExportFormat;
  label: string;
  description: string;
}

export interface ExportAppearanceQuickPickItem {
  appearance: ExportAppearance;
  label: string;
  description: string;
}

export interface ExportActionResult {
  status: "success" | "cancelled" | "needsRetry";
  message: string;
}

export interface ExportRecoveryResult {
  status: "cancelled" | "needsRetry";
  message: string;
}

interface ExportedBytes {
  bytes: Uint8Array;
}

export interface ExportCoordinatorDependencies<Target, Destination, Exported extends ExportedBytes> {
  cancelledMessage: string;
  selectFormat(target: Target): PromiseLike<ExportQuickPickItem | undefined>;
  selectAppearance?(
    target: Target,
    selected: ExportQuickPickItem,
    suggested: ExportAppearance | undefined,
  ): PromiseLike<ExportAppearance | undefined>;
  selectDestination(
    target: Target,
    selected: ExportQuickPickItem,
    appearance: ExportAppearance,
  ): PromiseLike<Destination | undefined>;
  exportArticle(
    target: Target,
    selected: ExportQuickPickItem,
    appearance: ExportAppearance,
  ): PromiseLike<Exported>;
  write(destination: Destination, bytes: Uint8Array): PromiseLike<void>;
  successMessage(target: Target, destination: Destination, exported: Exported): string;
  recordSuccess(
    target: Target,
    destination: Destination,
    exported: Exported,
    message: string,
  ): PromiseLike<void> | void;
  isMissingBrowser(error: unknown): boolean;
  recoverMissingBrowser(error: unknown): PromiseLike<ExportRecoveryResult>;
}

export function createExportCoordinator<Target, Destination, Exported extends ExportedBytes>(
  dependencies: ExportCoordinatorDependencies<Target, Destination, Exported>,
): (target: Target, suggestedAppearance?: ExportAppearance) => Promise<ExportActionResult> {
  return async (target, suggestedAppearance) => {
    const selected = await dependencies.selectFormat(target);
    if (!selected) {
      return { status: "cancelled", message: dependencies.cancelledMessage };
    }
    const appearance = dependencies.selectAppearance
      ? await dependencies.selectAppearance(target, selected, suggestedAppearance)
      : (suggestedAppearance ?? "day");
    if (!appearance) {
      return { status: "cancelled", message: dependencies.cancelledMessage };
    }
    const destination = await dependencies.selectDestination(target, selected, appearance);
    if (!destination) {
      return { status: "cancelled", message: dependencies.cancelledMessage };
    }

    try {
      const exported = await dependencies.exportArticle(target, selected, appearance);
      await dependencies.write(destination, exported.bytes);
      const message = dependencies.successMessage(target, destination, exported);
      await dependencies.recordSuccess(target, destination, exported, message);
      return { status: "success", message };
    } catch (error) {
      if (dependencies.isMissingBrowser(error)) {
        return dependencies.recoverMissingBrowser(error);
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

export function exportAppearanceQuickPickItems(t: VscodeTranslator): ExportAppearanceQuickPickItem[] {
  return [
    {
      appearance: "day",
      label: t("export.appearanceDay"),
      description: t("export.descriptionDay"),
    },
    {
      appearance: "night",
      label: t("export.appearanceNight"),
      description: t("export.descriptionNight"),
    },
  ];
}

export function defaultExportUri(
  target: ArticleTarget,
  format: ExportFormat,
  appearance: ExportAppearance = "day",
): URL {
  return pathToFileURL(
    join(target.root, dirname(target.articlePath), exportFilename(target.articleId, format, appearance)),
  );
}
