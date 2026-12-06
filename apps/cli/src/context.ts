import type { FaFaService, inspectExportBrowser, installExportBrowser } from "@fafa/application";
import { getFaFaHome } from "@fafa/config";
import type { SupportedLocale } from "@fafa/i18n";
import type { Command } from "commander";
import { type CliTranslator, createCliTranslator, resolveCliLocale } from "./i18n.js";
import type { CliIo } from "./io.js";

export interface GlobalOptions {
  json?: boolean;
  project?: string;
  home?: string;
  language?: string;
}

export interface CliCommandDependencies {
  exportArticle?: (
    service: FaFaService,
    article: string,
    options: Parameters<FaFaService["exportArticle"]>[1],
  ) => ReturnType<FaFaService["exportArticle"]>;
  inspectExportBrowser?: (
    home: string,
    options: Parameters<typeof inspectExportBrowser>[1],
  ) => ReturnType<typeof inspectExportBrowser>;
  installExportBrowser?: (
    home: string,
    options?: Parameters<typeof installExportBrowser>[1],
  ) => ReturnType<typeof installExportBrowser>;
  openBrowser?: (url: string) => Promise<void>;
  startDetachedDaemon?: (options: {
    home: string;
    port: number;
  }) => Promise<{ running: boolean; url?: string; port?: number; pid?: number }>;
  serviceRunner?: (
    command: string,
    args: string[],
  ) => Promise<{ stdout: string; stderr: string; exitCode: number }>;
  webDistDir?: string;
}

export interface CliContext {
  readonly io: CliIo;
  globals(): GlobalOptions;
  locale(): SupportedLocale;
  translate(): CliTranslator;
  json(): boolean;
  home(): string;
  serviceStart(input?: string): string;
}

export function createCliContext(program: Command, io: CliIo, initialLocale: SupportedLocale): CliContext {
  const globals = (): GlobalOptions => program.opts<GlobalOptions>();
  const locale = (): SupportedLocale => resolveCliLocale(globals().language, initialLocale);

  return {
    io,
    globals,
    locale,
    translate: () => createCliTranslator(locale()),
    json: () => Boolean(globals().json),
    home: () => globals().home ?? getFaFaHome(),
    serviceStart: (input?: string) => globals().project ?? input ?? process.cwd(),
  };
}

export async function withService<T>(
  startPath: string,
  home: string | undefined,
  callback: (service: FaFaService) => Promise<T>,
): Promise<T> {
  const { FaFaService } = await import("@fafa/application");
  const service = await FaFaService.open(startPath, home ? { home } : {});
  try {
    return await callback(service);
  } finally {
    service.close();
  }
}
