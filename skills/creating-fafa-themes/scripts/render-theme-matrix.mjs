#!/usr/bin/env node

import { execFile } from "node:child_process";
import { mkdir, readdir, rename, stat, writeFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const repositoryRoot = fileURLToPath(new URL("../../../", import.meta.url));
const prepareScript = fileURLToPath(new URL("./prepare-validation-project.mjs", import.meta.url));
const defaultFafa = resolve(repositoryRoot, "apps/cli/dist/bin.js");
const presetPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const widths = [390, 760];
const appearances = ["day", "night"];

function fail(message) {
  throw new Error(message);
}

export function parseArguments(argv) {
  const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (!flag?.startsWith("--") || value === undefined) {
      fail(
        "用法：render-theme-matrix.mjs --out <empty-directory> [--fafa <cli-entry>] [--browser-path <executable>]",
      );
    }
    if (flag !== "--out" && flag !== "--fafa" && flag !== "--browser-path") {
      fail(`未知参数：${flag}`);
    }
    if (values[flag]) fail(`参数不能重复：${flag}`);
    values[flag] = value;
  }
  if (!values["--out"]) fail("必须提供 --out");
  return {
    out: resolve(values["--out"]),
    fafa: resolve(values["--fafa"] ?? defaultFafa),
    ...(values["--browser-path"] ? { browserPath: resolve(values["--browser-path"]) } : {}),
  };
}

export function screenshotFilename(theme, appearance, width) {
  if (!presetPattern.test(theme)) fail(`无效的主题 ID：${theme}`);
  if (!appearances.includes(appearance)) fail(`无效的显示模式：${appearance}`);
  if (!widths.includes(width)) fail(`无效的截图宽度：${width}`);
  return `${theme}-${appearance}-${width}.png`;
}

export function createReviewDocument(previewHtml, appearance) {
  if (!appearances.includes(appearance)) fail(`无效的显示模式：${appearance}`);
  if (!previewHtml.includes("</head>")) fail("预览 HTML 缺少 </head>");
  const night = appearance === "night";
  const style = [
    "<style data-fafa-theme-review>",
    `html,body{margin:0;min-height:100%;background:${night ? "#111827" : "#fff"};color-scheme:${
      night ? "dark" : "light"
    }}`,
    "body{padding:0}.shell{box-sizing:border-box;width:100%;max-width:none;margin:0;padding:24px;box-shadow:none;background:#fff}",
    "@media(max-width:480px){.shell{padding:20px}}",
    "</style>",
  ].join("");
  return previewHtml.replace("</head>", `${style}</head>`);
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

function parseJsonOutput(stdout, command) {
  let result;
  try {
    result = JSON.parse(stdout);
  } catch {
    fail(`${command} 未返回有效 JSON`);
  }
  if (!result?.ok) {
    fail(`${command} 失败：${result?.error?.message ?? "未知错误"}`);
  }
  return result;
}

async function runFafa(fafa, arguments_, command) {
  try {
    const result = await execFileAsync(process.execPath, [fafa, "--json", ...arguments_], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
    return parseJsonOutput(result.stdout, command);
  } catch (error) {
    if (typeof error?.stdout === "string" && error.stdout.trim()) {
      return parseJsonOutput(error.stdout, command);
    }
    throw error;
  }
}

function presetIds(optionsResponse) {
  const presets = optionsResponse?.data?.themes;
  if (!Array.isArray(presets) || presets.length === 0) fail("fafa options 未返回内置主题");
  const ids = presets.map((preset) => preset?.id);
  if (ids.some((id) => typeof id !== "string" || !presetPattern.test(id))) {
    fail("fafa options 返回了无效的主题 ID");
  }
  if (new Set(ids).size !== ids.length) fail("fafa options 返回了重复的主题 ID");
  return ids;
}

async function writeReport(out, report) {
  const destination = resolve(out, "theme-review-report.json");
  const temporary = `${destination}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await rename(temporary, destination);
}

async function prepareThemeProject(out, fafa, theme) {
  const project = resolve(out, "projects", theme);
  const html = resolve(project, "theme-validation.html");
  await execFileAsync(process.execPath, [prepareScript, "--out", project, "--theme", theme], {
    encoding: "utf8",
  });
  const check = await runFafa(
    fafa,
    ["--project", project, "check", "content/theme-validation.md"],
    `${theme} check`,
  );
  const render = await runFafa(
    fafa,
    ["--project", project, "render", "content/theme-validation.md", "--out", html],
    `${theme} render`,
  );
  return {
    check: check.command,
    html,
    project,
    render: render.command,
  };
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseArguments(argv);
  await inspectOutputDirectory(options.out);
  await mkdir(resolve(options.out, "projects"), { recursive: true });
  await mkdir(resolve(options.out, "screenshots"), { recursive: true });

  const optionsResponse = await runFafa(options.fafa, ["options"], "options");
  const themes = presetIds(optionsResponse);
  const prepared = [];
  for (const theme of themes) {
    prepared.push({ theme, ...(await prepareThemeProject(options.out, options.fafa, theme)) });
  }

  const browserArguments = [
    "browser",
    "status",
    ...(options.browserPath ? ["--browser-path", options.browserPath] : []),
  ];
  const browserStatus = await runFafa(options.fafa, browserArguments, "browser status");
  const runtime = browserStatus.data;
  if (runtime?.status !== "ready") {
    const incompleteReport = {
      version: 1,
      status: "incomplete",
      browserSource: "missing",
      themes: prepared.map((review) => ({
        check: review.check,
        html: relative(options.out, review.html),
        render: review.render,
        theme: review.theme,
      })),
      screenshots: [],
    };
    await writeReport(options.out, incompleteReport);
    fail("BROWSER_NOT_FOUND：未找到可用浏览器；请显式配置浏览器或安装 FaFa 受管理运行时");
  }

  const screenshots = [];
  for (const review of prepared) {
    for (const appearance of appearances) {
      for (const width of widths) {
        const filename = screenshotFilename(review.theme, appearance, width);
        const output = resolve(options.out, "screenshots", filename);
        const exportArguments = [
          "--project",
          review.project,
          "export",
          "content/theme-validation.md",
          "--format",
          "png",
          "--appearance",
          appearance,
          "--width",
          String(width),
          "--out",
          output,
          ...(options.browserPath ? ["--browser-path", options.browserPath] : []),
        ];
        await runFafa(options.fafa, exportArguments, `${review.theme} export ${appearance} ${width}`);
        screenshots.push({
          appearance,
          file: relative(options.out, output),
          theme: review.theme,
          width,
        });
      }
    }
  }

  const report = {
    version: 1,
    status: "complete",
    browserSource: runtime.source,
    themes: prepared.map((review) => ({
      check: review.check,
      html: relative(options.out, review.html),
      render: review.render,
      theme: review.theme,
    })),
    screenshots,
  };
  await writeReport(options.out, report);
  process.stdout.write(`${JSON.stringify({ report: resolve(options.out, "theme-review-report.json") })}\n`);
  return report;
}

const directEntry = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (directEntry === import.meta.url) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
