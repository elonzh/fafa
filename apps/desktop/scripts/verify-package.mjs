import { constants } from "node:fs";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { execFile } from "node:child_process";

const execFileAsync = promisify(execFile);
const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptDirectory, "../../..");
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

const temporaryHome = await mkdtemp(join(tmpdir(), "fafa-package-verify-"));
try {
  const preview = join(temporaryHome, "preview.html");
  const version = await runCli(["--version"]);
  if (version.stdout.trim() !== "0.1.0") {
    throw new Error(`内置 CLI 版本不符合预期：${JSON.stringify(version.stdout.trim())}`);
  }

  const themes = await runCli(["theme", "list"]);
  for (const theme of presetThemes.slice(1)) {
    if (!themes.stdout.includes(theme)) throw new Error(`内置 CLI 未列出预置主题：${theme}`);
  }

  const commonArguments = ["--home", temporaryHome, "--project", exampleProject];
  await runCli([...commonArguments, "check", "content/hello-fafa.md", "--account", "demo"]);
  await runCli([
    ...commonArguments,
    "render",
    "content/hello-fafa.md",
    "--account",
    "demo",
    "--out",
    preview,
  ]);

  const html = await readFile(preview, "utf8");
  if (!html.includes("data:image/png") || !html.includes('style="')) {
    throw new Error("内置 CLI 生成的预览缺少内联素材或主题样式");
  }

  process.stdout.write(`FaFa.app GUI/CLI 统一包验证通过：${appDirectory}\n`);
} finally {
  await rm(temporaryHome, { recursive: true, force: true });
}
