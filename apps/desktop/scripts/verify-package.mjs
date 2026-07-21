import { constants } from "node:fs";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import sharp from "sharp";

const execFileAsync = promisify(execFile);
const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptDirectory, "../../..");
const desktopManifest = JSON.parse(
  await readFile(join(repositoryRoot, "apps", "desktop", "package.json"), "utf8"),
);
const defaultAppDirectory = join(
  repositoryRoot,
  "release",
  process.arch === "arm64" ? "mac-arm64" : "mac",
  "FaFa.app",
);
const appDirectory = resolve(process.argv[2] ?? defaultAppDirectory);
const resourcesDirectory = join(appDirectory, "Contents", "Resources");
const executable = join(appDirectory, "Contents", "MacOS", "FaFa");
const launcher = join(resourcesDirectory, "bin", "fafa");
const exampleProject = join(repositoryRoot, "examples", "getting-started");
const presetThemes = ["base", "default", "minimal", "warm", "tech", "elegant", "green"];
const codeThemes = [
  "github-light",
  "min-light",
  "light-plus",
  "rose-pine-dawn",
  "github-dark",
  "nord",
  "one-dark-pro",
  "dracula",
];

async function requirePath(path, mode = constants.F_OK) {
  try {
    await access(path, mode);
  } catch {
    throw new Error(`打包产物缺少必要文件：${path}`);
  }
}

async function runCli(arguments_) {
  try {
    return await execFileAsync(launcher, arguments_, {
      cwd: repositoryRoot,
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
    });
  } catch (error) {
    const stdout = error.stdout ? `\nstdout:\n${error.stdout}` : "";
    const stderr = error.stderr ? `\nstderr:\n${error.stderr}` : "";
    throw new Error(`内置 CLI 验证失败：fafa ${arguments_.join(" ")}${stdout}${stderr}`, {
      cause: error,
    });
  }
}

await requirePath(executable, constants.X_OK);
await requirePath(launcher, constants.X_OK);
await requirePath(join(resourcesDirectory, "app.asar"));
await Promise.all(
  presetThemes.map((theme) => requirePath(join(resourcesDirectory, "themes", `${theme}.css`))),
);
const applicationArchive = await readFile(join(resourcesDirectory, "app.asar"));
for (const message of ["Open a library to start writing", "打开内容库开始写作"]) {
  if (!applicationArchive.includes(Buffer.from(message))) {
    throw new Error(`桌面应用包缺少界面翻译：${message}`);
  }
}

const temporaryHome = await mkdtemp(join(tmpdir(), "fafa-package-verify-"));
try {
  const preview = join(temporaryHome, "preview.html");
  const version = await runCli(["--version"]);
  if (version.stdout.trim() !== desktopManifest.version) {
    throw new Error(`内置 CLI 版本不符合预期：${JSON.stringify(version.stdout.trim())}`);
  }

  const themes = await runCli(["theme", "list"]);
  for (const theme of presetThemes.slice(1)) {
    if (!themes.stdout.includes(theme)) throw new Error(`内置 CLI 未列出预置主题：${theme}`);
  }
  const englishHelp = await runCli(["--language", "en", "--help"]);
  const chineseHelp = await runCli(["--language", "zh-CN", "--help"]);
  if (!englishHelp.stdout.includes("FaFa local-first content rendering")) {
    throw new Error("内置 CLI 缺少英文帮助");
  }
  if (!chineseHelp.stdout.includes("FaFa 本地优先内容渲染")) {
    throw new Error("内置 CLI 缺少中文帮助");
  }

  const highlightedThemes = await runCli(["code-theme", "list"]);
  for (const theme of codeThemes) {
    if (!highlightedThemes.stdout.includes(theme)) {
      throw new Error(`内置 CLI 未列出 Shiki 主题：${theme}`);
    }
  }

  const commonArguments = ["--home", temporaryHome, "--project", exampleProject];
  await runCli([...commonArguments, "check", "content/markdown-syntax.md"]);
  await runCli([...commonArguments, "render", "content/markdown-syntax.md", "--out", preview]);

  const html = await readFile(preview, "utf8");
  const inlinePngs = [...html.matchAll(/data:image\/png;base64,([^"']+)/g)].map((match) =>
    Buffer.from(match[1], "base64"),
  );
  const inlinePngStats = await Promise.all(inlinePngs.map((bytes) => sharp(bytes).stats()));
  const diagramStats = inlinePngs.length > 1 ? await sharp(inlinePngs.at(-1)).stats() : undefined;
  if (inlinePngs.length < 5) {
    throw new Error("内置 CLI 生成的预览缺少封面、静态 LaTeX 或 Mermaid 素材");
  }
  if (
    !diagramStats?.channels.slice(0, 3).every((channel) => channel.max > channel.min) ||
    (diagramStats.channels[3] !== undefined && diagramStats.channels[3].min !== 255)
  ) {
    throw new Error("内置 CLI 生成的 Mermaid PNG 是纯色或包含透明像素");
  }
  if (
    !inlinePngStats.some(
      (stats) =>
        stats.channels[3]?.min === 0 &&
        stats.channels.slice(0, 3).every((channel) => channel.max > channel.min),
    )
  ) {
    throw new Error("内置 CLI 生成的预览缺少透明且非纯色的 LaTeX PNG");
  }
  if (
    !/background-color:\s*#[\da-f]{6}/i.test(html) ||
    !/<span leaf="" style="color:\s*#[\da-f]{6}/i.test(html)
  ) {
    throw new Error("内置 CLI 生成的预览缺少 Shiki 主题背景或语法着色");
  }
  if (html.includes("flowchart LR") || html.includes("<script")) {
    throw new Error("内置 CLI 生成的预览泄漏了 Mermaid 源码或运行时脚本");
  }
  if (
    /<(?:mjx-container|svg)\b/i.test(html) ||
    html.includes('<span leaf="">x = \\frac') ||
    html.includes("tex2svg")
  ) {
    throw new Error("内置 CLI 生成的预览泄漏了 LaTeX 源码、SVG 或 MathJax 运行时");
  }

  process.stdout.write(
    `FaFa.app 中英文 GUI/CLI、Shiki、MathJax 与 Mermaid 统一包验证通过：${appDirectory}\n`,
  );
} finally {
  await rm(temporaryHome, { recursive: true, force: true });
}
