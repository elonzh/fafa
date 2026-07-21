import { access, readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vitepress";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const siteRoot = resolve(scriptDirectory, "..");
const outputDirectory = join(siteRoot, ".vitepress", "dist");
const pages = [
  "index.html",
  "guide/getting-started.html",
  "guide/installation.html",
  "guide/content-library.html",
  "guide/markdown.html",
  "guide/obsidian.html",
  "guide/desktop.html",
  "guide/vscode.html",
  "reference/configuration.html",
  "reference/frontmatter.html",
  "reference/cli.html",
  "reference/themes.html",
  "reference/troubleshooting.html",
  "maintainers/releasing.html",
  "en/index.html",
  "en/guide/getting-started.html",
  "en/guide/installation.html",
  "en/guide/content-library.html",
  "en/guide/markdown.html",
  "en/guide/obsidian.html",
  "en/guide/desktop.html",
  "en/guide/vscode.html",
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

await build(siteRoot);
await Promise.all(pages.map((page) => access(join(outputDirectory, page))));

const base = normalizeBase(process.env.FAFA_DOCS_BASE ?? "/");
const home = await readFile(join(outputDirectory, "index.html"), "utf8");
const englishHome = await readFile(join(outputDirectory, "en", "index.html"), "utf8");

for (const [name, html, markers] of [
  ["中文首页", home, ["发发 FaFa", `${base}guide/getting-started`, `${base}en/`]],
  ["英文首页", englishHome, ["From Markdown to a WeChat draft", `${base}en/guide/getting-started`]],
]) {
  for (const marker of markers) {
    if (!html.includes(marker)) throw new Error(`${name}缺少构建标记：${marker}`);
  }
}

const files = await htmlFiles(outputDirectory);
for (const file of files) {
  const html = await readFile(file, "utf8");
  if (base !== "/" && /(?:href|src)="\/(?!fafa\/)/.test(html)) {
    throw new Error(`页面包含绕过 Pages base 的站内绝对路径：${file}`);
  }
  for (const privateMarker of ["docs/superpowers", "docs/implementation", "docs/discovery", "docs/adr"]) {
    if (html.includes(privateMarker)) throw new Error(`公开页面泄漏内部文档路径 ${privateMarker}：${file}`);
  }
}

process.stdout.write(`FaFa 文档站点验证通过：${pages.length} 个中英文页面，base=${base}\n`);
