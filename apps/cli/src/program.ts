import { type SupportedLocale, localeFromEnvironment } from "@fafa/i18n";
import { Command } from "commander";
import cliManifest from "../package.json" with { type: "json" };
import { registerAccountCommands } from "./commands/account.js";
import { registerArticleCommands } from "./commands/article.js";
import { registerBrowserCommands } from "./commands/browser.js";
import { registerDraftCommands } from "./commands/draft.js";
import { registerExportCommand } from "./commands/export.js";
import { registerOperationsCommand } from "./commands/operations.js";
import { registerOptionsCommand } from "./commands/options.js";
import { registerProjectCommands } from "./commands/project.js";
import { registerWorkbenchCommands } from "./commands/workbench.js";
import { type CliCommandDependencies, createCliContext } from "./context.js";
import { createCliTranslator } from "./i18n.js";
import { type CliIo, defaultIo } from "./io.js";

export function createCli(
  io: CliIo = defaultIo,
  initialLocale: SupportedLocale = localeFromEnvironment(process.env),
  dependencies: CliCommandDependencies = {},
): Command {
  const t = createCliTranslator(initialLocale);
  const program = new Command();
  program
    .name("fafa")
    .description(t("app.description"))
    .version(cliManifest.version)
    .option("--json", t("option.json"))
    .option("--project <path>", t("option.project"))
    .option("--home <path>", t("option.home"))
    .option("--language <locale>", t("option.language"))
    .showHelpAfterError()
    .exitOverride()
    .configureOutput({
      writeOut: (message) => io.stdout(message),
      writeErr: (message) => io.stderr(message),
    });

  const context = createCliContext(program, io, initialLocale);
  registerProjectCommands(program, context);
  registerOptionsCommand(program, context);
  registerArticleCommands(program, context);
  registerExportCommand(program, context, dependencies);
  registerBrowserCommands(program, context, dependencies);
  registerDraftCommands(program, context);
  registerOperationsCommand(program, context);
  registerAccountCommands(program, context);
  registerWorkbenchCommands(program, context, dependencies);
  return program;
}
