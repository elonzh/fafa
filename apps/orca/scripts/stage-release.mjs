import { execFile } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(appRoot, "../..");
const pluginRoot = join(appRoot, "plugin");

const outFlagIndex = process.argv.indexOf("--out");
const outDir =
  outFlagIndex >= 0 && process.argv[outFlagIndex + 1]
    ? resolve(process.argv[outFlagIndex + 1])
    : join(repoRoot, "out", "orca-plugin");

const manifest = JSON.parse(await readFile(join(pluginRoot, "orca-plugin.json"), "utf8"));
const workerSource = await readFile(join(pluginRoot, "dist", "worker.mjs"), "utf8");
const externalImports = [...workerSource.matchAll(/^\s*import\s+[^"']*from\s*["']([^"']+)["']/gm)]
  .map((match) => match[1])
  .filter((specifier) => specifier && !isBuiltin(specifier) && !specifier.startsWith("."));

if (externalImports.length > 0) {
  throw new Error(
    `Standalone worker bundle must not contain non-builtin static imports: ${externalImports.join(", ")}`,
  );
}

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });
await cp(pluginRoot, outDir, {
  recursive: true,
  force: true,
  filter: (source) => !source.split(/[\\/]/).includes(".orca"),
});

const marketplaceReadme = `# 发发 FaFa for Orca

本地优先的微信公众号 Markdown 草稿发布工具箱 [Orca](https://www.onorca.dev) 插件。默认简体中文界面，并完整支持英文。

## 主要能力

- **工作区内容库发现**：自动识别 Orca 本地工作区根目录中的 \`fafa.config.yaml\`，支持一键初始化内容库。
- **文章侧边栏**：筛选文章、在 Orca 编辑器中打开源文稿、执行离线校验诊断，并切换工作区默认排版或单篇 front matter 覆盖（\`theme\`、自定义 CSS、\`codeTheme\`、\`imageCaption\`）。
- **离线微信排版预览**：支持桌面（760px）/ 手机（390px）宽度与日间/夜间外层阅读画布切换，不修改源文稿，也不覆盖文章配色或反色图片、Mermaid 与 LaTeX 静态图。
- **多格式导出**：复用共享导出管线生成 HTML、PDF 与 PNG，缺失 Chromium 运行时时支持一键安装恢复。
- **草稿箱安全边界**：仅写入微信公众号草稿箱，绝不执行正式发布；写入前必须完成无副作用预检并核对构建哈希后显式确认。
- **账号与操作历史**：管理公众号账号、探测草稿接口能力并查看本地操作记录。

## 运行前提

从 GitHub 或 Orca Marketplace 独立安装时，插件通过本机 \`fafa\` CLI 的 JSON 协议复用核心能力（自动依次查找 **设置 -> 插件 -> 发发 FaFa -> FaFa CLI 可执行文件路径**、\`~/.local/bin/fafa\` 与 \`PATH\`）。

生产环境可通过 npm 安装 FaFa CLI：\`npm install -g @elonzh/fafa\`（主仓库：<https://github.com/elonzh/fafa>）。

## 在 Orca 中安装

\`\`\`sh
orca plugin install elonzh/orca-fafa --json
\`\`\`

确认 Orca 输出的权限清单后，按提示附带 \`--approve <fingerprint>\` 完成安装。

## 源码与许可

- 主仓库：<https://github.com/elonzh/fafa>
- Orca 插件分发仓库：<https://github.com/elonzh/orca-fafa>
- 许可证：MIT
`;

const mitLicense = `MIT License

Copyright (c) ${new Date().getFullYear()} elonzh

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

await writeFile(join(outDir, "README.md"), marketplaceReadme, "utf8");
await writeFile(join(outDir, "LICENSE"), mitLicense, "utf8");

async function runOrca(args) {
  const { stdout, stderr } = await execFileAsync("orca", args, {
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  if (stderr) process.stderr.write(stderr);
  const parsed = JSON.parse(stdout);
  if (!parsed.ok) {
    throw new Error(`orca ${args.join(" ")} failed: ${parsed.error?.message ?? stdout}`);
  }
  return parsed.result;
}

await runOrca(["plugin", "validate", outDir, "--json"]);
const inspected = await runOrca(["plugin", "inspect", outDir, "--json"]);
await runOrca(["plugin", "check", outDir, "--json"]);

process.stdout.write(
  `Staged standalone Orca plugin v${manifest.version} at ${outDir} (files=${inspected.fileCount}, bytes=${inspected.totalBytes}, hash=${inspected.contentHash.slice(0, 12)})\n`,
);
