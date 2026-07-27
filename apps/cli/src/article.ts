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
  if (!sourcePath) {
    throw new FaFaError("CONFIG_INVALID", createCliTranslator(locale)("stdin.sourcePath"));
  }
  return service.buildSource(await io.readStdin(), sourcePath);
}

export function assertValid(build: BuildResult, locale: SupportedLocale): void {
  if (hasErrors(build.artifact.diagnostics)) {
    throw new FaFaError("CHECK_FAILED", createCliTranslator(locale)("check.failed"), {
      diagnostics: build.artifact.diagnostics,
    });
  }
}

export function safeFilename(value: string): string {
  return value.replaceAll(/[^a-zA-Z0-9._-]+/g, "-");
}
