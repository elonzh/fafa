import type { BuildResult, FaFaService } from "@fafa/application";
import { FaFaError, hasErrors } from "@fafa/domain";
import type { SupportedLocale } from "@fafa/i18n";
import { createCliTranslator } from "./i18n.js";
import type { CliIo } from "./io.js";

export async function buildInput(
  service: FaFaService,
  article: string,
  sourcePath: string | undefined,
  io: CliIo,
  locale: SupportedLocale,
): Promise<BuildResult> {
  if (article !== "-") return service.build(article);
  const source = await readStdinSource(sourcePath, io, locale);
  return service.buildSource(source.markdown, source.sourcePath);
}

export async function readStdinSource(
  sourcePath: string | undefined,
  io: CliIo,
  locale: SupportedLocale,
): Promise<{ markdown: string; sourcePath: string }> {
  if (!sourcePath) {
    throw new FaFaError("CONFIG_INVALID", createCliTranslator(locale)("stdin.sourcePath"));
  }
  return { markdown: await io.readStdin(), sourcePath };
}

export function assertValid(build: BuildResult, locale: SupportedLocale): void {
  if (hasErrors(build.artifact.diagnostics)) {
    throw new FaFaError("CHECK_FAILED", createCliTranslator(locale)("check.failed"), {
      diagnostics: build.artifact.diagnostics,
    });
  }
}
