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

export function createExportCoordinator<Target>(
  action: (target: Target) => Promise<ExportActionResult>,
): (target: Target) => Promise<ExportActionResult> {
  return (target) => action(target);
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
