import { execFile } from "node:child_process";
import { access, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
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
const extracted = await realpath(await mkdtemp(join(tmpdir(), "fafa-vscode-verify-")));

try {
  await access(vsix);
  await execFileAsync("unzip", ["-q", vsix, "-d", extracted]);
  const extension = join(extracted, "extension");
  const required = [
    "dist/extension.cjs",
    "package.nls.json",
    "package.nls.zh-cn.json",
    "media/fafa.svg",
    "themes/base.css",
    "themes/default.css",
    "themes/minimal.css",
    "themes/warm.css",
    "themes/tech.css",
    "themes/elegant.css",
    "themes/green.css",
    "node_modules/mathjax/package.json",
    "node_modules/@mathjax/mathjax-newcm-font/package.json",
    "node_modules/sharp/package.json",
  ];
  await Promise.all(required.map((path) => access(join(extension, path))));

  const packagedManifest = JSON.parse(await readFile(join(extension, "package.json"), "utf8"));
  const [englishMessages, chineseMessages] = await Promise.all([
    readFile(join(extension, "package.nls.json"), "utf8").then(JSON.parse),
    readFile(join(extension, "package.nls.zh-cn.json"), "utf8").then(JSON.parse),
  ]);
  const englishKeys = Object.keys(englishMessages).sort();
  const chineseKeys = Object.keys(chineseMessages).sort();
  if (JSON.stringify(englishKeys) !== JSON.stringify(chineseKeys)) {
    throw new Error("VSIX 中英文扩展清单翻译键不一致");
  }
  const manifestPlaceholders = JSON.stringify(packagedManifest).match(/%([^%]+)%/g) ?? [];
  for (const placeholder of manifestPlaceholders) {
    const key = placeholder.slice(1, -1);
    if (!(key in englishMessages) || !(key in chineseMessages)) {
      throw new Error(`VSIX 扩展清单缺少中英文翻译：${key}`);
    }
  }
  const commands = new Set(packagedManifest.contributes?.commands?.map((entry) => entry.command));
  for (const command of [
    "fafa.previewArticle",
    "fafa.selectArticleTheme",
    "fafa.selectArticleCodeTheme",
    "fafa.selectArticleImageCaption",
    "fafa.selectImageCaption",
    "fafa.planDraft",
    "fafa.pushDraft",
  ]) {
    if (!commands.has(command)) throw new Error(`VSIX 缺少命令：${command}`);
  }
  for (const menu of ["view/item/context", "explorer/context", "editor/context", "webview/context"]) {
    const entries = packagedManifest.contributes?.menus?.[menu];
    if (!entries?.some((entry) => entry.command === "fafa.selectArticleImageCaption")) {
      throw new Error(`VSIX 图片图注命令缺少右键菜单贡献点：${menu}`);
    }
  }
  const bundle = await readFile(join(extension, "dist", "extension.cjs"), "utf8");
  for (const marker of [
    "data-fafa-line",
    "data-fafa-device",
    "fafa-preview-fab",
    "fafa-code-theme",
    "fafa-image-caption",
    "beautiful-mermaid-png",
    "mathjax-",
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
  const formulaScript = [
    "const mathJaxRoot = process.argv[1];",
    "const { pathToFileURL } = require('node:url');",
    "const MathJaxPackage = require(mathJaxRoot);",
    "const sharp = require(process.argv[2]);",
    "MathJaxPackage.init({",
    "  loader: {",
    "    paths: { mathjax: pathToFileURL(mathJaxRoot).href },",
    "    load: ['input/tex-base', '[tex]/ams', '[tex]/newcommand', 'output/svg'],",
    "  },",
    "  tex: { packages: ['base', 'ams', 'newcommand'] },",
    "  svg: { fontCache: 'none' },",
    "  output: { linebreaks: { inline: false } },",
    "}).then(async (mathJax) => {",
    "  const node = await mathJax.tex2svgPromise(String.raw`\\frac{1}{2}`, {",
    "    display: true, em: 16, ex: 8, containerWidth: 720,",
    "  });",
    "  const adaptor = mathJax.startup.adaptor;",
    "  const svg = adaptor.serializeXML(adaptor.tags(node, 'svg')[0]);",
    "  const bytes = await sharp(Buffer.from(svg.replaceAll('currentColor', '#24292f'))).png().toBuffer();",
    "  if (!bytes.length) throw new Error('empty formula image');",
    "  mathJax.done();",
    "}).catch((error) => { console.error(error); process.exitCode = 1; });",
  ].join("\n");
  try {
    await execFileAsync(
      process.execPath,
      [
        "-e",
        formulaScript,
        join(extension, "node_modules", "mathjax"),
        join(extension, "node_modules", "sharp"),
      ],
      { cwd: extension, maxBuffer: 32 * 1024 * 1024 },
    );
  } catch (error) {
    const stderr =
      error && typeof error === "object" && "stderr" in error ? String(error.stderr) : String(error);
    throw new Error(
      `VSIX 中 MathJax 独立渲染失败（stderr ${stderr.length} 字节）：\n${stderr.slice(-5_000)}`,
      { cause: error },
    );
  }
  process.stdout.write(
    `FaFa VSIX 中英文清单、交互预览、右键菜单、Oniguruma 高亮、MathJax 与原生素材管线验证通过：${vsix}\n`,
  );
} finally {
  await rm(extracted, { recursive: true, force: true });
}
