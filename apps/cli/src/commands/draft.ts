import { FaFaError, hasErrors } from "@fafa/domain";
import type { Command } from "commander";
import { type CliContext, withService } from "../context.js";
import { emitDiagnostics, success } from "../io.js";

export function registerDraftCommands(program: Command, context: CliContext): void {
  const t = context.translate();
  const draft = program.command("draft").description(t("draft.description"));
  const push = draft.command("push <article>").description(t("draft.push.description"));
  push.option("--account <id>", t("draft.account")).option("--dry-run", t("draft.dryRun"));
  push.action(async (article: string) => {
    const options = push.opts<{ account?: string; dryRun?: boolean }>();
    await withService(context.serviceStart(article), context.globals().home, async (service) => {
      if (options.dryRun) {
        const plan = await service.planDraftPush(article, options.account);
        emitDiagnostics(context.io, plan.diagnostics);
        if (hasErrors(plan.diagnostics)) {
          throw new FaFaError("CHECK_FAILED", context.translate()("draft.planFailed"), {
            diagnostics: plan.diagnostics,
          });
        }
        success(
          context.io,
          context.json(),
          "draft.push.dry-run",
          plan,
          context.translate()("draft.planSuccess", {
            action: plan.action,
            uploads: plan.uploads,
            reused: plan.reusedUploads,
          }),
        );
        return;
      }
      const receipt = await service.pushDraft(article, options.account);
      success(
        context.io,
        context.json(),
        "draft.push",
        receipt,
        context.translate()("draft.pushSuccess", {
          action:
            receipt.action === "created"
              ? context.translate()("draft.created")
              : context.translate()("draft.updated"),
          mediaId: receipt.mediaId,
        }),
      );
    });
  });
}
