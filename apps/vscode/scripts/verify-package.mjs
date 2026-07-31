import { execFile } from "node:child_process";
import { access, mkdtemp, readFile, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { extractZip } from "./extract-zip.mjs";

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
  await extractZip(vsix, extracted);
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
    "themes/official.css",
    "node_modules/mathjax/package.json",
    "node_modules/@mathjax/mathjax-newcm-font/package.json",
    "node_modules/sharp/package.json",
    "node_modules/playwright-core/package.json",
    "node_modules/playwright-core/cli.js",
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
    "fafa.exportArticle",
    "fafa.installExportBrowser",
    "fafa.planDraft",
    "fafa.pushDraft",
  ]) {
    if (!commands.has(command)) throw new Error(`VSIX 缺少命令：${command}`);
  }
  if (!packagedManifest.contributes?.configuration?.properties?.["fafa.browserPath"]) {
    throw new Error("VSIX 缺少 fafa.browserPath 用户设置");
  }
  for (const menu of ["view/item/context", "explorer/context", "editor/context", "webview/context"]) {
    const entries = packagedManifest.contributes?.menus?.[menu];
    if (!entries?.some((entry) => entry.command === "fafa.selectArticleImageCaption")) {
      throw new Error(`VSIX 图片图注命令缺少右键菜单贡献点：${menu}`);
    }
  }
  for (const menu of ["view/item/context", "explorer/context", "editor/context", "webview/context"]) {
    const entries = packagedManifest.contributes?.menus?.[menu];
    if (!entries?.some((entry) => entry.command === "fafa.exportArticle")) {
      throw new Error(`VSIX 导出命令缺少右键菜单贡献点：${menu}`);
    }
  }
  const bundle = await readFile(join(extension, "dist", "extension.cjs"), "utf8");
  for (const marker of [
    "data-fafa-line",
    "data-fafa-device",
    'data-fafa-appearance="day"',
    "data-fafa-appearance-option",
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
  const playwrightScript = [
    "const { createRequire } = require('node:module');",
    "const { pathToFileURL } = require('node:url');",
    "const extensionRequire = createRequire(pathToFileURL(process.argv[1]).href);",
    "const playwright = extensionRequire('playwright-core');",
    "if (!playwright.chromium || typeof playwright.chromium.launch !== 'function') {",
    "  throw new Error('playwright-core chromium API is unavailable');",
    "}",
  ].join("\n");
  await execFileAsync(process.execPath, ["-e", playwrightScript, join(extension, "dist", "extension.cjs")]);
  const browserStatusScript = [
    "const { readFile } = require('node:fs/promises');",
    "const Module = require('node:module');",
    "const { dirname } = require('node:path');",
    "const bundlePath = process.argv[1];",
    "const home = process.argv[2];",
    "class Placeholder {}",
    "const fallback = new Proxy(function () {}, {",
    "  apply() { return {}; },",
    "  construct() { return {}; },",
    "});",
    "const vscode = new Proxy({",
    "  env: { language: 'en' },",
    "  DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2 },",
    "  TreeItem: Placeholder,",
    "}, { get(target, property) { return property in target ? target[property] : fallback; } });",
    "const originalLoad = Module._load;",
    "Module._load = function (request, parent, isMain) {",
    "  if (request === 'vscode') return vscode;",
    "  return originalLoad.call(this, request, parent, isMain);",
    "};",
    "(async () => {",
    "  const source = await readFile(bundlePath, 'utf8');",
    "  const extensionModule = new Module(bundlePath, module);",
    "  extensionModule.filename = bundlePath;",
    "  extensionModule.paths = Module._nodeModulePaths(dirname(bundlePath));",
    "  extensionModule._compile(`${source}\\nmodule.exports.__inspectBrowserRuntime = inspectBrowserRuntime;`, bundlePath);",
    "  const status = await extensionModule.exports.__inspectBrowserRuntime({",
    "    home,",
    "    probeChannel: async () => false,",
    "  });",
    "  if (status.status !== 'missing' || status.source !== 'missing') {",
    "    throw new Error(`unexpected browser status: ${JSON.stringify(status)}`);",
    "  }",
    "})().catch((error) => { console.error(error); process.exitCode = 1; });",
  ].join("\n");
  await execFileAsync(
    process.execPath,
    ["-e", browserStatusScript, join(extension, "dist", "extension.cjs"), join(extracted, "runtime-home")],
    { maxBuffer: 32 * 1024 * 1024 },
  );

  const packagedPaths = [];
  async function collectPaths(root, prefix = "") {
    for (const entry of await readdir(root, { withFileTypes: true })) {
      const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
      packagedPaths.push({ path: relativePath, directory: entry.isDirectory() });
      if (entry.isDirectory()) await collectPaths(join(root, entry.name), relativePath);
    }
  }
  await collectPaths(extension);
  const forbidden = packagedPaths.find(
    (entry) =>
      entry.path.split("/").includes(".local-browsers") ||
      (!entry.directory &&
        /(?:^|\/)(?:chrome|chromium|msedge|headless_shell|chrome-headless-shell|headless-shell|Google Chrome|Microsoft Edge)(?:\.exe)?$/i.test(
          entry.path,
        )),
  );
  if (forbidden) {
    throw new Error(`VSIX 不得包含浏览器目录或可执行文件：${forbidden.path}`);
  }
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
    `FaFa VSIX 中英文清单、导出菜单、Playwright Core、共享浏览器状态、无浏览器二进制、交互预览、Oniguruma 高亮、MathJax 与原生素材管线验证通过：${vsix}\n`,
  );
} finally {
  await rm(extracted, { recursive: true, force: true });
}
