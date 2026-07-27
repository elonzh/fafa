import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { safeFilename } from "@fafa/exporter";
import type { Command } from "commander";
import { assertValid, buildInput } from "../article.js";
import { type CliContext, withService } from "../context.js";
import { emitDiagnostics, success } from "../io.js";

export function registerArticleCommands(program: Command, context: CliContext): void {
  const t = context.translate();
  const check = program.command("check <article>").description(t("check.description"));
  check.option("--source-path <path>", t("sourcePath.description"));
  check.action(async (article: string) => {
    const options = check.opts<{ sourcePath?: string }>();
    const start = context.serviceStart(article === "-" ? options.sourcePath : article);
    await withService(start, context.globals().home, async (service) => {
      const build = await buildInput(service, article, options.sourcePath, context.io, context.locale());
      emitDiagnostics(context.io, build.artifact.diagnostics);
      assertValid(build, context.locale());
      success(
        context.io,
        context.json(),
        "check",
        {
          articleId: build.artifact.articleId,
          buildHash: build.artifact.buildHash,
          diagnostics: build.artifact.diagnostics,
        },
        context.translate()("check.success", { articleId: build.artifact.articleId }),
      );
    });
  });

  const render = program.command("render <article>").description(t("render.description"));
  render
    .option("--source-path <path>", t("sourcePath.description"))
    .option("--out <path>", t("render.output"));
  render.action(async (article: string) => {
    const options = render.opts<{ sourcePath?: string; out?: string }>();
    const start = context.serviceStart(article === "-" ? options.sourcePath : article);
    await withService(start, context.globals().home, async (service) => {
      const build = await buildInput(service, article, options.sourcePath, context.io, context.locale());
      emitDiagnostics(context.io, build.artifact.diagnostics);
      assertValid(build, context.locale());
      const output = options.out
        ? resolve(options.out)
        : join(build.project.root, ".fafa", "previews", `${safeFilename(build.artifact.articleId)}.html`);
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, build.previewHtml, "utf8");
      success(
        context.io,
        context.json(),
        "render",
        {
          articleId: build.artifact.articleId,
          buildHash: build.artifact.buildHash,
          output,
          diagnostics: build.artifact.diagnostics,
        },
        context.translate()("render.success", { output }),
      );
    });
  });
}
