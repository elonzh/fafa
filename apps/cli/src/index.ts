import { localeFromEnvironment } from "@fafa/i18n";
import { languageFromArgv, resolveCliLocale } from "./i18n.js";
import { type CliIo, defaultIo, exitCode, failure } from "./io.js";
import { createCli } from "./program.js";
import type { CliCommandDependencies } from "./context.js";

export type { CliIo } from "./io.js";
export type { CliCommandDependencies } from "./context.js";
export { createCli } from "./program.js";

function flagsBeforeSeparator(argv: readonly string[]): readonly string[] {
  const separator = argv.indexOf("--");
  return separator >= 0 ? argv.slice(0, separator) : argv;
}

export async function runCli(
  argv = process.argv,
  io: CliIo = defaultIo,
  dependencies: CliCommandDependencies = {},
): Promise<number> {
  const preSeparator = flagsBeforeSeparator(argv);
  const json = preSeparator.includes("--json");
  const environmentLocale = localeFromEnvironment(process.env);
  try {
    const locale = resolveCliLocale(languageFromArgv(preSeparator), environmentLocale);
    await createCli(io, locale, dependencies).parseAsync(argv, { from: "node" });
    return 0;
  } catch (error) {
    const code = exitCode(error);
    failure(io, json, error, code);
    return code;
  }
}
