import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { FaFaError } from "@fafa/domain";
import { EXPORT_FORMATS, type ExportFormat } from "@fafa/exporter";
import type { Command } from "commander";
import { safeFilename } from "../article.js";
import { type CliCommandDependencies, type CliContext, withService } from "../context.js";
import { success } from "../io.js";

interface ExportOptions {
  format: string;
  out?: string;
  width?: string;
  browserPath?: string;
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

function defaultOutput(root: string, article: string, format: ExportFormat): string {
  const extension = extname(article);
  const name = safeFilename(basename(article, extension));
  return join(root, ".fafa", "exports", `${name}.${format}`);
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
    .option("--out <path>", t("export.output"))
    .option("--width <pixels>", t("export.width"))
    .option("--browser-path <path>", t("export.browserPath"));
  command.action(async (article: string) => {
    const options = command.opts<ExportOptions>();
    const format = parseFormat(options.format, context);
    const width = parseWidth(options.width, format, context);
    const exportArticle =
      dependencies.exportArticle ??
      ((service, articleInput, exportOptions) => service.exportArticle(articleInput, exportOptions));
    await withService(context.serviceStart(article), context.globals().home, async (service) => {
      const exported = await exportArticle(service, article, {
        format,
        ...(width === undefined ? {} : { width }),
        ...(options.browserPath ? { browserPath: options.browserPath } : {}),
      });
      const output = options.out
        ? resolve(options.out)
        : defaultOutput(service.project.root, article, format);
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, exported.bytes);
      success(
        context.io,
        context.json(),
        "export",
        {
          format: exported.format,
          output,
          buildHash: exported.buildHash,
          browserSource: exported.browserSource,
        },
        context.translate()("export.success", { format: exported.format.toUpperCase(), output }),
      );
    });
  });
}
