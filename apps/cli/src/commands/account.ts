import {
  loadUserConfig,
  removeAccount,
  resolveWechatCredential,
  toPublicUserConfig,
  upsertAccount,
} from "@fafa/config";
import { FaFaError } from "@fafa/domain";
import { createDefaultWechatClient } from "@fafa/wechat-adapter";
import type { Command } from "commander";
import type { CliContext } from "../context.js";
import { line, success } from "../io.js";

export function registerAccountCommands(program: Command, context: CliContext): void {
  const t = context.translate();
  const account = program.command("account").description(t("account.description"));
  const accountAdd = account.command("add").description(t("account.add.description"));
  accountAdd
    .requiredOption("--id <id>", t("account.id"))
    .requiredOption("--name <name>", t("account.name"))
    .requiredOption("--app-id <id>", t("account.appId"))
    .option("--test", t("account.test"))
    .option("--app-secret-env <name>", t("account.secretEnv"));
  accountAdd.action(async () => {
    const options = accountAdd.opts<{
      id: string;
      name: string;
      appId: string;
      test?: boolean;
      appSecretEnv?: string;
    }>();
    const secret = options.appSecretEnv ? process.env[options.appSecretEnv] : undefined;
    if (options.appSecretEnv && !secret) {
      throw new FaFaError(
        "CREDENTIAL_MISSING",
        context.translate()("account.emptyEnv", { name: options.appSecretEnv }),
      );
    }
    const config = await upsertAccount(
      {
        id: options.id,
        platform: "wechat",
        name: options.name,
        appId: options.appId,
        ...(secret ? { appSecret: secret } : {}),
        test: Boolean(options.test),
      },
      context.home(),
    );
    const publicConfig = toPublicUserConfig(config);
    success(
      context.io,
      context.json(),
      "account.add",
      { account: publicConfig.accounts.find((candidate) => candidate.id === options.id) },
      context.translate()("account.saved", { id: options.id }),
    );
  });

  account
    .command("list")
    .description(t("account.list.description"))
    .action(async () => {
      const config = await loadUserConfig(context.home());
      const publicConfig = toPublicUserConfig(config);
      success(
        context.io,
        context.json(),
        "account.list",
        publicConfig,
        context.translate()("account.count", { count: publicConfig.accounts.length }),
      );
      if (!context.json()) {
        for (const item of publicConfig.accounts) {
          context.io.stdout(line(`- ${item.id}\t${item.name}\t${item.appId}`));
        }
      }
    });

  account
    .command("remove <id>")
    .description(t("account.remove.description"))
    .action(async (id: string) => {
      await removeAccount(id, context.home());
      success(
        context.io,
        context.json(),
        "account.remove",
        { id },
        context.translate()("account.removed", { id }),
      );
    });

  account
    .command("probe <id>")
    .description(t("account.probe.description"))
    .action(async (id: string) => {
      const credential = await resolveWechatCredential(id, context.home());
      const result = await createDefaultWechatClient(context.home()).probeDraftCapability(credential);
      success(
        context.io,
        context.json(),
        "account.probe",
        { accountId: id, ...result },
        context.translate()("account.available", { id }),
      );
    });
}
