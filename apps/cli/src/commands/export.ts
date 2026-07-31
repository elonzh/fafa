import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { FaFaError } from "@fafa/domain";
import {
  EXPORT_APPEARANCES,
  EXPORT_FORMATS,
  type ExportAppearance,
  type ExportFormat,
  exportFilename,
} from "@fafa/exporter";
import type { Command } from "commander";
import { readStdinSource } from "../article.js";
import { type CliCommandDependencies, type CliContext, withService } from "../context.js";
import { success } from "../io.js";

interface ExportOptions {
  format: string;
  appearance: string;
  out?: string;
  width?: string;
  browserPath?: string;
  sourcePath?: string;
}

function parseAppearance(value: string, context: CliContext): ExportAppearance {
  if ((EXPORT_APPEARANCES as readonly string[]).includes(value)) {
    return value as ExportAppearance;
  }
  throw new FaFaError("CONFIG_INVALID", context.translate()("export.appearanceError", { appearance: value }));
}

function parseFormat(value: string, context: CliContext): ExportFormat {
  if ((EXPORT_FORMATS as readonly string[]).includes(value)) return value as ExportFormat;
  throw new FaFaError("CONFIG_INVALID", context.translate()("export.formatError", { format: value }));
}

function parseWidth(
  value: string | undefined,
  format: ExportFormat,
  context: CliContext,
): number | undefined {
  if (value === undefined) return undefined;
  if (format !== "png") {
    throw new FaFaError("CONFIG_INVALID", context.translate()("export.widthFormatError"));
  }
  const width = Number(value);
  if (!Number.isInteger(width) || width < 240 || width > 2000) {
    throw new FaFaError("CONFIG_INVALID", context.translate()("export.widthError"));
  }
  return width;
}

function defaultOutput(
  root: string,
  articleId: string,
  format: ExportFormat,
  appearance: ExportAppearance,
): string {
  return join(root, ".fafa", "exports", exportFilename(articleId, format, appearance));
}

export function registerExportCommand(
  program: Command,
  context: CliContext,
  dependencies: CliCommandDependencies = {},
): void {
  const t = context.translate();
  const command = program.command("export <article>").description(t("export.description"));
  command
    .option("--format <format>", t("export.format"), "html")
    .option("--appearance <appearance>", t("export.appearance"), "day")
    .option("--out <path>", t("export.output"))
    .option("--width <pixels>", t("export.width"))
    .option("--browser-path <path>", t("export.browserPath"))
    .option("--source-path <path>", t("sourcePath.description"));
  command.action(async (article: string) => {
    const options = command.opts<ExportOptions>();
    const format = parseFormat(options.format, context);
    const appearance = parseAppearance(options.appearance, context);
    const width = parseWidth(options.width, format, context);
    const exportArticle =
      dependencies.exportArticle ??
      ((service, articleInput, exportOptions) => service.exportArticle(articleInput, exportOptions));
    const exportOptions = {
      format,
      appearance,
      ...(width === undefined ? {} : { width }),
      ...(options.browserPath ? { browserPath: options.browserPath } : {}),
    };
    const start = context.serviceStart(article === "-" ? options.sourcePath : article);
    await withService(start, context.globals().home, async (service) => {
      const exported =
        article === "-"
          ? await readStdinSource(options.sourcePath, context.io, context.locale()).then((source) =>
              service.exportSource(source.markdown, source.sourcePath, exportOptions),
            )
          : await exportArticle(service, article, exportOptions);
      const output = options.out
        ? resolve(options.out)
        : defaultOutput(service.project.root, exported.articleId, format, appearance);
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, exported.bytes);
      success(
        context.io,
        context.json(),
        "export",
        {
          format: exported.format,
          appearance: exported.appearance,
          output,
          buildHash: exported.buildHash,
          browserSource: exported.browserSource,
        },
        context.translate()("export.success", { format: exported.format.toUpperCase(), output }),
      );
    });
  });
}
