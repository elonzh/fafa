import { FaFaError } from "@fafa/domain";
import type { Command } from "commander";
import { type CliContext, withService } from "../context.js";
import { line, success } from "../io.js";

export function registerOperationsCommand(program: Command, context: CliContext): void {
  const t = context.translate();
  const operations = program.command("operations").description(t("operations.description"));
  operations.option("--limit <number>", t("operations.limit"), "50");
  operations.action(async () => {
    const options = operations.opts<{ limit: string }>();
    const rawLimit = options.limit.trim();
    const limit = /^\d+$/.test(rawLimit) ? Number.parseInt(rawLimit, 10) : Number.NaN;
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw new FaFaError("CONFIG_INVALID", context.translate()("operations.limitError"));
    }
    const records = await withService(context.serviceStart(), context.globals().home, async (service) =>
      service.state.listOperations(limit),
    );
    success(
      context.io,
      context.json(),
      "operations",
      { operations: records },
      context.translate()("operations.count", { count: records.length }),
    );
    if (!context.json()) {
      for (const record of records) {
        context.io.stdout(line(`- ${record.status}\t${record.type}\t${record.id}`));
      }
    }
  });
}
