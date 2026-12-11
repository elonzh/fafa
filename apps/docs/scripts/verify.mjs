import { spawn } from "node:child_process";
import { access, readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const siteRoot = resolve(scriptDirectory, "..");
const outputDirectory = join(siteRoot, "build");
const pages = [
  "index.html",
  "guide/getting-started.html",
  "guide/installation.html",
  "guide/web-workbench.html",
  "guide/content-library.html",
  "guide/markdown.html",
  "guide/obsidian.html",
  "reference/configuration.html",
  "reference/frontmatter.html",
  "reference/cli.html",
  "reference/themes.html",
  "reference/troubleshooting.html",
  "maintainers/releasing.html",
  "en/index.html",
  "en/guide/getting-started.html",
  "en/guide/installation.html",
  "en/guide/web-workbench.html",
  "en/guide/content-library.html",
  "en/guide/markdown.html",
  "en/guide/obsidian.html",
  "en/reference/configuration.html",
  "en/reference/frontmatter.html",
  "en/reference/cli.html",
  "en/reference/themes.html",
  "en/reference/troubleshooting.html",
  "en/maintainers/releasing.html",
];

function normalizeBase(base) {
  const withLeadingSlash = base.startsWith("/") ? base : `/${base}`;
  return withLeadingSlash.endsWith("/") ? withLeadingSlash : `${withLeadingSlash}/`;
}

async function htmlFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory()
        ? htmlFiles(path)
        : Promise.resolve(entry.name.endsWith(".html") ? [path] : []);
    }),
  );
  return files.flat();
}

function escapeRegExp(value) {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

await new Promise((resolveBuild, rejectBuild) => {
  const command = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
  const child = spawn(command, ["exec", "docusaurus", "build"], {
    cwd: siteRoot,
    env: process.env,
    shell: process.platform === "win32",
    stdio: "inherit",
  });
  child.once("error", rejectBuild);
  child.once("exit", (code) => {
    if (code === 0) resolveBuild();
    else rejectBuild(new Error(`Docusaurus 构建失败，退出码 ${code ?? "unknown"}`));
  });
});
await Promise.all(pages.map((page) => access(join(outputDirectory, page))));

const base = normalizeBase(process.env.FAFA_DOCS_BASE ?? "/");
const home = await readFile(join(outputDirectory, "index.html"), "utf8");
const englishHome = await readFile(join(outputDirectory, "en", "index.html"), "utf8");

for (const [name, html, markers] of [
  ["中文首页", home, ["发发 FaFa", `${base}guide/getting-started`, `${base}en/`, "指南", "参考"]],
  [
    "英文首页",
    englishHome,
    [
      "From Markdown to a WeChat draft",
      `${base}en/guide/getting-started`,
      "Guide",
      "Reference",
      "Maintainers",
      "English",
    ],
  ],
]) {
  for (const marker of markers) {
    if (!html.includes(marker)) throw new Error(`${name}缺少构建标记：${marker}`);
  }
}

const files = await htmlFiles(outputDirectory);
const strayRootAssetPattern =
  base !== "/" ? new RegExp(`(?:href|src)="/(?!/|${escapeRegExp(base.slice(1))})`) : null;
for (const file of files) {
  const html = await readFile(file, "utf8");
  if (strayRootAssetPattern && strayRootAssetPattern.test(html)) {
    throw new Error(`页面包含绕过 Pages base (${base}) 的站内绝对路径：${file}`);
  }
  for (const privateMarker of [
    "docs/architecture",
    "docs/superpowers",
    "docs/implementation",
    "docs/discovery",
    "docs/adr",
  ]) {
    if (html.includes(privateMarker)) throw new Error(`公开页面泄漏内部文档路径 ${privateMarker}：${file}`);
  }
}

const outputFiles = await readdir(outputDirectory, { recursive: true });
if (!outputFiles.some((file) => String(file).includes("search-index"))) {
  throw new Error("Docusaurus 构建缺少本地搜索索引");
}

process.stdout.write(`FaFa Docusaurus 文档站点验证通过：${pages.length} 个中英文页面，base=${base}\n`);
