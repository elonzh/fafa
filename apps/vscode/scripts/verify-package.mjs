import { execFile } from "node:child_process";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const extensionRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = resolve(extensionRoot, "../..");
const manifest = JSON.parse(await readFile(join(extensionRoot, "package.json"), "utf8"));
const target = `${process.platform}-${process.arch}`;
const vsix = resolve(
  process.argv[2] ?? join(repositoryRoot, "release", `fafa-vscode-${manifest.version}-${target}.vsix`),
);
const extracted = await mkdtemp(join(tmpdir(), "fafa-vscode-verify-"));

try {
  await access(vsix);
  await execFileAsync("unzip", ["-q", vsix, "-d", extracted]);
  const extension = join(extracted, "extension");
  const required = [
    "dist/extension.cjs",
    "media/fafa.svg",
    "themes/base.css",
    "themes/default.css",
    "themes/minimal.css",
    "themes/warm.css",
    "themes/tech.css",
    "themes/elegant.css",
    "themes/green.css",
    "node_modules/sharp/package.json",
  ];
  await Promise.all(required.map((path) => access(join(extension, path))));

  const packagedManifest = JSON.parse(await readFile(join(extension, "package.json"), "utf8"));
  const commands = new Set(packagedManifest.contributes?.commands?.map((entry) => entry.command));
  for (const command of [
    "fafa.previewArticle",
    "fafa.selectArticleTheme",
    "fafa.selectArticleCodeTheme",
    "fafa.planDraft",
    "fafa.pushDraft",
  ]) {
    if (!commands.has(command)) throw new Error(`VSIX 缺少命令：${command}`);
  }
  for (const menu of ["view/item/context", "explorer/context", "editor/context", "webview/context"]) {
    if (!packagedManifest.contributes?.menus?.[menu]?.length) {
      throw new Error(`VSIX 缺少右键菜单贡献点：${menu}`);
    }
  }
  const bundle = await readFile(join(extension, "dist", "extension.cjs"), "utf8");
  for (const marker of [
    "data-fafa-line",
    "data-fafa-device",
    "fafa-preview-fab",
    "fafa-code-theme",
    "beautiful-mermaid-png",
    "@shikijs+engine-oniguruma",
    "script-src 'nonce-",
  ]) {
    if (!bundle.includes(marker)) throw new Error(`VSIX 交互预览缺少标记：${marker}`);
  }
  if (bundle.includes("@shikijs+engine-javascript")) {
    throw new Error("VSIX 不得捆绑会与扩展宿主 RegExp 兼容层冲突的 Shiki JavaScript 引擎");
  }

  const script = [
    "const sharp = require(process.argv[1]);",
    "sharp({ create: { width: 2, height: 2, channels: 4, background: '#336699' } })",
    "  .png()",
    "  .toBuffer()",
    "  .then((bytes) => { if (!bytes.length) process.exitCode = 1; })",
    "  .catch((error) => { console.error(error); process.exitCode = 1; });",
  ].join("\n");
  await execFileAsync(process.execPath, ["-e", script, join(extension, "node_modules", "sharp")]);
  process.stdout.write(`FaFa VSIX 结构、交互预览、右键菜单、Oniguruma 高亮和原生素材管线验证通过：${vsix}\n`);
} finally {
  await rm(extracted, { recursive: true, force: true });
}
