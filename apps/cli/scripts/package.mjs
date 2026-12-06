import { execFile } from "node:child_process";
import { access, chmod, cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { build } from "tsup";
import {
  CLI_NPM_PACKAGE_NAME,
  cliTarballFilename,
  collectCliRuntimeDependencies,
  createCliPublishManifest,
} from "./package-lib.mjs";

const execFileAsync = promisify(execFile);
const cliRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = resolve(cliRoot, "../..");
const manifest = JSON.parse(await readFile(join(cliRoot, "package.json"), "utf8"));
const outDir = resolve(process.argv[2] ?? join(repositoryRoot, "out", "cli-npm"));
const stagingRoot = await realpath(await mkdtemp(join(tmpdir(), "fafa-cli-npm-")));

const npmReadme = `# 发发 FaFa (\`${CLI_NPM_PACKAGE_NAME}\`)

本地优先的微信公众号 Markdown 排版预览、导出与草稿投递工具箱（CLI + 内置本机常驻 Web 工作台）。以 Markdown、front matter 和本地素材为权威来源，生成稳定的微信公众号 HTML、离线预览与 HTML/PDF/PNG 导出，并安全地创建或原位更新公众号草稿箱。

> FaFa 的远端终点永远是微信公众号草稿箱，没有正式发布命令；最终发布必须在公众号后台人工完成。

## 安装 / Install

需要 Node.js 22 或更高版本：

\`\`\`sh
npm install -g ${CLI_NPM_PACKAGE_NAME}
fafa --version
\`\`\`

也可以免安装单次执行：

\`\`\`sh
npx ${CLI_NPM_PACKAGE_NAME} --version
\`\`\`

## 本地常驻 Web 工作台 / Local Web Workbench

\`\`\`sh
# 一键安装开机自启常驻服务（默认监听 http://127.0.0.1:47890）
fafa service install

# 打开本地 Web 工作台（默认直连 http://127.0.0.1:47890，支持指定目录、--article 直达文章或 --print-url 输出链接）
fafa ui
fafa ui ./my-content --article content/hello.md
fafa ui ./my-content --article content/hello.md --print-url
\`\`\`

## 常用命令行 / Quick Start

\`\`\`sh
fafa init ./my-content
fafa --project ./my-content articles
fafa --project ./my-content check content/hello.md
fafa --project ./my-content render content/hello.md
fafa --project ./my-content export content/hello.md --format png --width 390
fafa --project ./my-content draft push content/hello.md --account main --dry-run
\`\`\`

## 安装 Agent Skills / Install Agent Skills

配合 Codex、Claude Code 等 Agent 使用时，可从 GitHub 安装仓库内置的 \`fafa\` 与 \`creating-fafa-themes\` Skills：

\`\`\`sh
npx skills add elonzh/fafa --global
\`\`\`

## 文档与仓库 / Links

- 公开文档：<https://elonzh.github.io/fafa/>
- 源码仓库：<https://github.com/elonzh/fafa>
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

try {
  const { dependencies } = await collectCliRuntimeDependencies(repositoryRoot);
  const publishManifest = createCliPublishManifest(manifest.version, dependencies);

  await build({
    entry: {
      bin: join(cliRoot, "src/bin.ts"),
      index: join(cliRoot, "src/index.ts"),
    },
    format: ["esm"],
    platform: "node",
    target: "node22",
    outDir: join(stagingRoot, "dist"),
    clean: true,
    dts: false,
    sourcemap: false,
    splitting: true,
    noExternal: [/^@fafa\//],
    external: Object.keys(dependencies),
    esbuildPlugins: [
      {
        name: "fafa-cli-publish-manifest",
        setup(pluginBuild) {
          pluginBuild.onLoad({ filter: /apps[\\/]cli[\\/]package\.json$/ }, () => ({
            contents: JSON.stringify({
              name: publishManifest.name,
              version: publishManifest.version,
            }),
            loader: "json",
          }));
        },
      },
    ],
    tsconfig: join(cliRoot, "tsconfig.json"),
    silent: true,
  });

  await chmod(join(stagingRoot, "dist", "bin.js"), 0o755);
  await cp(join(repositoryRoot, "packages/renderer-wechat/themes"), join(stagingRoot, "themes"), {
    recursive: true,
    force: true,
  });
  const webDistDir = join(repositoryRoot, "apps/web/dist");
  await access(join(webDistDir, "index.html"));
  await cp(webDistDir, join(stagingRoot, "web"), {
    recursive: true,
    force: true,
  });
  await writeFile(join(stagingRoot, "package.json"), `${JSON.stringify(publishManifest, null, 2)}\n`, "utf8");
  await writeFile(join(stagingRoot, "README.md"), npmReadme, "utf8");
  await writeFile(join(stagingRoot, "LICENSE"), mitLicense, "utf8");

  await mkdir(outDir, { recursive: true });
  const expectedTarball = join(outDir, cliTarballFilename(manifest.version));
  await rm(expectedTarball, { force: true });

  const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
  const result = await execFileAsync(npmCommand, ["pack", "--pack-destination", outDir], {
    cwd: stagingRoot,
    encoding: "utf8",
    shell: process.platform === "win32",
    maxBuffer: 10 * 1024 * 1024,
  });
  if (result.stderr) process.stderr.write(result.stderr);

  await access(expectedTarball);
  process.stdout.write(`${expectedTarball}\n`);
} finally {
  await rm(stagingRoot, { recursive: true, force: true });
}
