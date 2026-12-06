import {
  listCodeHighlightThemes,
  listImageCaptionModes,
  listWechatThemePresets,
} from "@fafa/renderer-wechat";
import type { Command } from "commander";
import type { CliContext } from "../context.js";
import { line, success } from "../io.js";

const EXPORT_FORMATS = ["html", "pdf", "png"] as const;
const EXPORT_APPEARANCES = ["day", "night"] as const;

const CONFIG_FIELDS = {
  projectConfig: {
    file: "fafa.config.yaml",
    keys: {
      theme: "defaults.theme",
      codeTheme: "defaults.codeTheme",
      imageCaption: "defaults.imageCaption",
      author: "defaults.author",
    },
  },
  frontmatter: {
    keys: [
      "id",
      "title",
      "author",
      "cover",
      "summary",
      "sourceUrl",
      "comments",
      "theme",
      "codeTheme",
      "imageCaption",
    ],
    forbidden: ["account", "accountId", "accounts"],
  },
} as const;

export function registerOptionsCommand(program: Command, context: CliContext): void {
  const t = context.translate();

  program
    .command("options")
    .description(t("options.description"))
    .action(() => {
      const currentT = context.translate();
      const locale = context.locale();
      const themes = listWechatThemePresets(locale);
      const codeThemes = listCodeHighlightThemes(locale);
      const imageCaptions = listImageCaptionModes(locale);

      const payload = {
        themes,
        codeThemes,
        imageCaptions,
        export: {
          formats: [...EXPORT_FORMATS],
          appearances: [...EXPORT_APPEARANCES],
        },
        fields: CONFIG_FIELDS,
      };

      if (context.json()) {
        success(context.io, true, "options", payload, "");
        return;
      }

      context.io.stdout(line(currentT("options.section.themes")));
      for (const theme of themes) {
        context.io.stdout(line(`  - ${theme.id}\t${theme.name}\t${theme.description}`));
      }

      context.io.stdout(line(""));
      context.io.stdout(line(currentT("options.section.codeThemes")));
      for (const codeTheme of codeThemes) {
        context.io.stdout(line(`  - ${codeTheme.id}\t${codeTheme.name}\t${codeTheme.description}`));
      }

      context.io.stdout(line(""));
      context.io.stdout(line(currentT("options.section.imageCaptions")));
      for (const mode of imageCaptions) {
        context.io.stdout(line(`  - ${mode.id}\t${mode.name}\t${mode.description}`));
      }

      context.io.stdout(line(""));
      context.io.stdout(line(currentT("options.section.export")));
      context.io.stdout(line(`  - format: ${EXPORT_FORMATS.join(", ")}`));
      context.io.stdout(line(`  - appearance: ${EXPORT_APPEARANCES.join(", ")}`));

      context.io.stdout(line(""));
      context.io.stdout(line(currentT("options.section.fields")));
      context.io.stdout(line(`  - ${currentT("options.fields.project")}`));
      context.io.stdout(line(`  - ${currentT("options.fields.frontmatter")}`));
    });
}
