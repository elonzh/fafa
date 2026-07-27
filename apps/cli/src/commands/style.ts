import {
  loadProject,
  setProjectDefaultCodeTheme,
  setProjectDefaultImageCaption,
  setProjectDefaultTheme,
} from "@fafa/config";
import { FaFaError } from "@fafa/domain";
import {
  listCodeHighlightThemes,
  listImageCaptionModes,
  listWechatThemePresets,
  resolveCodeHighlightTheme,
  resolveImageCaptionMode,
  resolveWechatTheme,
} from "@fafa/renderer-wechat";
import type { Command } from "commander";
import type { CliContext } from "../context.js";
import { line, success } from "../io.js";

export function registerStyleCommands(program: Command, context: CliContext): void {
  const t = context.translate();
  const theme = program.command("theme").description(t("theme.description"));

  theme
    .command("list")
    .description(t("theme.list.description"))
    .action(() => {
      const presets = listWechatThemePresets(context.locale());
      success(
        context.io,
        context.json(),
        "theme.list",
        { presets },
        context.translate()("theme.list.count", { count: presets.length }),
      );
      if (!context.json()) {
        for (const preset of presets) {
          context.io.stdout(line(`- ${preset.id}\t${preset.name}\t${preset.description}`));
        }
      }
    });

  const themeSet = theme.command("set").description(t("theme.set.description"));
  themeSet.option("--preset <id>", t("theme.set.preset")).option("--file <path>", t("theme.set.file"));
  themeSet.action(async () => {
    const options = themeSet.opts<{ preset?: string; file?: string }>();
    if (Boolean(options.preset) === Boolean(options.file)) {
      throw new FaFaError("CONFIG_INVALID", context.translate()("theme.set.choice"));
    }
    const project = await loadProject(context.serviceStart());
    if (options.preset && !listWechatThemePresets(context.locale()).some(({ id }) => id === options.preset)) {
      throw new FaFaError("CONFIG_INVALID", context.translate()("theme.set.unknown", { id: options.preset }));
    }
    const selected = await resolveWechatTheme(
      project.root,
      options.preset ?? (options.file as string),
      context.locale(),
    );
    const updated = await setProjectDefaultTheme(project.root, selected.reference);
    success(
      context.io,
      context.json(),
      "theme.set",
      {
        reference: selected.reference,
        source: selected.source,
        name: selected.name,
        configPath: updated.configPath,
      },
      context.translate()("theme.set.success", { reference: selected.reference }),
    );
  });

  const codeTheme = program.command("code-theme").description(t("codeTheme.description"));
  codeTheme
    .command("list")
    .description(t("codeTheme.list.description"))
    .action(() => {
      const presets = listCodeHighlightThemes(context.locale());
      success(
        context.io,
        context.json(),
        "code-theme.list",
        { presets },
        context.translate()("codeTheme.list.count", { count: presets.length }),
      );
      if (!context.json()) {
        for (const preset of presets) {
          context.io.stdout(line(`- ${preset.id}\t${preset.name}\t${preset.description}`));
        }
      }
    });

  const codeThemeSet = codeTheme
    .command("set")
    .description(t("codeTheme.set.description"))
    .requiredOption("--preset <id>", t("codeTheme.set.preset"));
  codeThemeSet.action(async () => {
    const { preset } = codeThemeSet.opts<{ preset: string }>();
    const selected = resolveCodeHighlightTheme(preset, context.locale());
    const project = await loadProject(context.serviceStart());
    const updated = await setProjectDefaultCodeTheme(project.root, selected.id);
    success(
      context.io,
      context.json(),
      "code-theme.set",
      {
        reference: selected.id,
        name: selected.name,
        configPath: updated.configPath,
      },
      context.translate()("codeTheme.set.success", { reference: selected.id }),
    );
  });

  const imageCaption = program.command("image-caption").description(t("caption.description"));
  imageCaption
    .command("list")
    .description(t("caption.list.description"))
    .action(() => {
      const modes = listImageCaptionModes(context.locale());
      success(
        context.io,
        context.json(),
        "image-caption.list",
        { modes },
        context.translate()("caption.list.count", { count: modes.length }),
      );
      if (!context.json()) {
        for (const mode of modes) {
          context.io.stdout(line(`- ${mode.id}\t${mode.name}\t${mode.description}`));
        }
      }
    });

  const imageCaptionSet = imageCaption
    .command("set")
    .description(t("caption.set.description"))
    .requiredOption("--mode <id>", t("caption.set.mode"));
  imageCaptionSet.action(async () => {
    const { mode } = imageCaptionSet.opts<{ mode: string }>();
    const selected = resolveImageCaptionMode(mode);
    const project = await loadProject(context.serviceStart());
    const updated = await setProjectDefaultImageCaption(project.root, selected);
    const summary = listImageCaptionModes(context.locale()).find(({ id }) => id === selected);
    success(
      context.io,
      context.json(),
      "image-caption.set",
      {
        reference: selected,
        name: summary?.name ?? selected,
        configPath: updated.configPath,
      },
      context.translate()("caption.set.success", { reference: selected }),
    );
  });
}
