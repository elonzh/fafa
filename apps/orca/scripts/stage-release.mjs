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

const marketplaceReadme = `# FaFa for Orca

Local-first Markdown publishing toolbox for WeChat Official Account drafts inside [Orca](https://www.onorca.dev).

## Features

- **Workspace Discovery**: Automatically detects local Orca workspaces containing \`fafa.config.yaml\`.
- **Articles Sidebar**: Filter articles, open source Markdown in Orca's editor, run offline validation diagnostics, and switch workspace defaults or article front matter overrides (\`theme\`, custom CSS, \`codeTheme\`, \`imageCaption\`).
- **Offline WeChat Preview Panel**: Toggle between 760px desktop and 390px mobile widths and day/night outer reading canvas without modifying source content or inverting media.
- **Document Export**: Export HTML, PDF, and PNG using FaFa's shared export pipeline, with one-click managed Chromium browser installation when missing.
- **Draft-Box Safety**: Strictly delivers to the WeChat Official Account draft box only—never publishes directly—requiring side-effect-free preflight and explicit confirmation with build-hash verification.
- **Accounts & History**: Manage WeChat Official Account credentials, probe draft API capabilities, and inspect recent operations.
- **Bilingual UI**: Full \`zh-CN\` and \`en\` localization following Orca's interface language.

## Requirements

When installed standalone from GitHub or Orca Marketplace, this plugin runs FaFa through your local \`fafa\` CLI (auto-detected from \`PATH\` or \`~/.local/bin/fafa\`, or configured via **Settings -> Plugins -> FaFa -> FaFa CLI Executable Path**).

Install the FaFa CLI from the main repository: <https://cnb.cool/elonzh/fafa>

## Install in Orca

\`\`\`sh
orca plugin install elonzh/orca-fafa --json
\`\`\`

Review the requested capabilities printed by Orca and re-run with the returned \`--approve <fingerprint>\` flag.

## Source & License

- Main project: <https://cnb.cool/elonzh/fafa>
- Plugin distribution repository: <https://github.com/elonzh/orca-fafa>
- License: MIT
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
