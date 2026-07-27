import type { Command } from "commander";
import { type CliCommandDependencies, type CliContext, withService } from "../context.js";
import { success } from "../io.js";

export function registerBrowserCommands(
  program: Command,
  context: CliContext,
  dependencies: CliCommandDependencies = {},
): void {
  const t = context.translate();
  const browser = program.command("browser").description(t("browser.description"));

  const status = browser.command("status").description(t("browser.status.description"));
  status.option("--browser-path <path>", t("export.browserPath"));
  status.action(async () => {
    const options = status.opts<{ browserPath?: string }>();
    const inspect =
      dependencies.inspectExportBrowser ??
      ((service, inspectionOptions) => service.inspectExportBrowser(inspectionOptions));
    const result = await withService(context.serviceStart(), context.globals().home, async (service) =>
      inspect(service, options.browserPath ? { browserPath: options.browserPath } : {}),
    );
    success(
      context.io,
      context.json(),
      "browser.status",
      result,
      result.status === "ready"
        ? context.translate()("browser.status.ready", { source: result.source })
        : context.translate()("browser.status.missing"),
    );
  });

  const install = browser.command("install").description(t("browser.install.description"));
  install.action(async () => {
    const installBrowser = dependencies.installExportBrowser ?? ((service) => service.installExportBrowser());
    const result = await withService(context.serviceStart(), context.globals().home, async (service) =>
      installBrowser(service),
    );
    success(
      context.io,
      context.json(),
      "browser.install",
      result,
      context.translate()("browser.install.success", { source: result.source }),
    );
  });
}
