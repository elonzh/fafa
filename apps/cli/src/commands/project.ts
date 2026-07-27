import { resolve } from "node:path";
import { createProject } from "@fafa/config";
import type { Command } from "commander";
import { type CliContext, withService } from "../context.js";
import { line, success } from "../io.js";

export function registerProjectCommands(program: Command, context: CliContext): void {
  const t = context.translate();

  program
    .command("init [directory]")
    .description(t("init.description"))
    .action(async (directory = ".") => {
      const project = await createProject(resolve(directory));
      success(
        context.io,
        context.json(),
        "init",
        { root: project.root, configPath: project.configPath },
        context.translate()("init.success", { root: project.root }),
      );
    });

  program
    .command("articles")
    .description(t("articles.description"))
    .action(async () => {
      const articles = await withService(context.serviceStart(), context.globals().home, (service) =>
        service.listArticles(),
      );
      success(
        context.io,
        context.json(),
        "articles",
        { articles },
        context.translate()("articles.count", { count: articles.length }),
      );
      if (!context.json()) {
        for (const article of articles) context.io.stdout(line(`- ${article.id}\t${article.path}`));
      }
    });
}
