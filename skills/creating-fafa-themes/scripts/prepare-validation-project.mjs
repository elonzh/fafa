#!/usr/bin/env node

import { copyFile, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { extname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const presetPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function fail(message) {
  throw new Error(message);
}

function parseArguments(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (!flag?.startsWith("--") || value === undefined) {
      fail("用法：prepare-validation-project.mjs --out <empty-directory> --theme <preset-id-or-css-path>");
    }
    if (flag !== "--out" && flag !== "--theme") fail(`未知参数：${flag}`);
    if (options[flag]) fail(`参数不能重复：${flag}`);
    options[flag] = value;
  }
  if (!options["--out"] || !options["--theme"]) {
    fail("必须同时提供 --out 与 --theme");
  }
  return { out: resolve(options["--out"]), theme: options["--theme"] };
}

async function inspectOutputDirectory(out) {
  try {
    const outputStat = await stat(out);
    if (!outputStat.isDirectory()) fail(`目标路径不是目录：${out}`);
    if ((await readdir(out)).length > 0) fail(`目标目录必须为空：${out}`);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
}

async function resolveTheme(themeInput) {
  if (presetPattern.test(themeInput)) {
    return { reference: themeInput, source: "preset" };
  }

  if (extname(themeInput).toLowerCase() !== ".css") {
    fail(`主题必须是小写预置 ID 或 CSS 文件：${themeInput}`);
  }

  const sourcePath = isAbsolute(themeInput) ? themeInput : resolve(themeInput);
  let sourceStat;
  try {
    sourceStat = await stat(sourcePath);
  } catch (error) {
    if (error?.code === "ENOENT") fail(`主题 CSS 不存在：${sourcePath}`);
    throw error;
  }
  if (!sourceStat.isFile()) fail(`主题 CSS 必须是普通文件：${sourcePath}`);
  return {
    reference: "themes/candidate.css",
    source: "file",
    sourcePath,
  };
}

async function main() {
  const { out, theme: themeInput } = parseArguments(process.argv.slice(2));
  await inspectOutputDirectory(out);
  const theme = await resolveTheme(themeInput);
  const assetsDirectory = fileURLToPath(new URL("../assets/", import.meta.url));
  const [article, illustration] = await Promise.all([
    readFile(join(assetsDirectory, "theme-validation.md")),
    readFile(join(assetsDirectory, "theme-validation.svg")),
  ]);

  await mkdir(join(out, "content", "assets"), { recursive: true });
  if (theme.sourcePath) {
    await mkdir(join(out, "themes"), { recursive: true });
    await copyFile(theme.sourcePath, join(out, theme.reference));
  }

  const config = [
    "version: 1",
    "contentDirs:",
    "  - content",
    "defaults:",
    `  theme: ${theme.reference}`,
    "  codeTheme: github-light",
    "  imageCaption: alt-first",
    "",
  ].join("\n");
  const articlePath = join(out, "content", "theme-validation.md");
  await Promise.all([
    writeFile(join(out, "fafa.config.yaml"), config, "utf8"),
    writeFile(articlePath, article),
    writeFile(join(out, "content", "assets", "theme-validation.svg"), illustration),
  ]);

  process.stdout.write(
    `${JSON.stringify({
      article: articlePath,
      root: out,
      source: theme.source,
      theme: theme.reference,
    })}\n`,
  );
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
