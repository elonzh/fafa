import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const extensionRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = resolve(extensionRoot, "../..");
const manifest = JSON.parse(await readFile(join(extensionRoot, "package.json"), "utf8"));
const target = `${process.platform}-${process.arch}`;
const output = join(repositoryRoot, "release", `fafa-vscode-${manifest.version}-${target}.vsix`);
const stagingRoot = await realpath(await mkdtemp(join(tmpdir(), "fafa-vscode-package-")));
const execFileAsync = promisify(execFile);
const vsceApi = createRequire(import.meta.url).resolve("@vscode/vsce");

async function copyPackage(source, targetPath) {
  await mkdir(dirname(targetPath), { recursive: true });
  await cp(await realpath(source), targetPath, { recursive: true, force: true, dereference: true });
}

try {
  await Promise.all(
    ["dist", "media", "themes", "README.md", "package.nls.json", "package.nls.zh-cn.json"].map((entry) =>
      cp(join(extensionRoot, entry), join(stagingRoot, entry), {
        recursive: true,
        force: true,
        dereference: true,
      }),
    ),
  );

  const sharpSource = await realpath(join(extensionRoot, "node_modules", "sharp"));
  const mathJaxSource = await realpath(join(extensionRoot, "node_modules", "mathjax"));
  const playwrightSource = await realpath(join(extensionRoot, "node_modules", "playwright-core"));
  const installedSharp = JSON.parse(await readFile(join(sharpSource, "package.json"), "utf8"));
  const installedMathJax = JSON.parse(await readFile(join(mathJaxSource, "package.json"), "utf8"));
  const installedPlaywright = JSON.parse(await readFile(join(playwrightSource, "package.json"), "utf8"));
  const packagedManifest = {
    ...manifest,
    private: undefined,
    scripts: undefined,
    devDependencies: undefined,
    dependencies: {
      mathjax: installedMathJax.version,
      "playwright-core": installedPlaywright.version,
      sharp: installedSharp.version,
    },
  };
  await writeFile(join(stagingRoot, "package.json"), `${JSON.stringify(packagedManifest, null, 2)}\n`);
  await writeFile(join(stagingRoot, ".vscodeignore"), "**/*.map\n");

  const sharpModules = dirname(sharpSource);
  const mathJaxModules = dirname(mathJaxSource);
  await copyPackage(sharpSource, join(stagingRoot, "node_modules", "sharp"));
  await copyPackage(mathJaxSource, join(stagingRoot, "node_modules", "mathjax"));
  await copyPackage(playwrightSource, join(stagingRoot, "node_modules", "playwright-core"));
  await copyPackage(
    join(mathJaxModules, "@mathjax", "mathjax-newcm-font"),
    join(stagingRoot, "node_modules", "@mathjax", "mathjax-newcm-font"),
  );
  await copyPackage(join(sharpModules, "detect-libc"), join(stagingRoot, "node_modules", "detect-libc"));
  await copyPackage(join(sharpModules, "semver"), join(stagingRoot, "node_modules", "semver"));
  for (const entry of await readdir(join(sharpModules, "@img"))) {
    await copyPackage(join(sharpModules, "@img", entry), join(stagingRoot, "node_modules", "@img", entry));
  }

  await mkdir(dirname(output), { recursive: true });
  const options = {
    cwd: stagingRoot,
    packagePath: output,
    target,
    dependencies: true,
    skipLicense: true,
    allowUnusedFilesPattern: true,
  };
  const source = [
    `const { createVSIX } = require(${JSON.stringify(vsceApi)});`,
    `createVSIX(${JSON.stringify(options)}).catch((error) => {`,
    "  console.error(error);",
    "  process.exitCode = 1;",
    "});",
  ].join("\n");
  const result = await execFileAsync(process.execPath, ["-e", source], {
    cwd: stagingRoot,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.stdout.write(`${output}\n`);
} finally {
  await rm(stagingRoot, { recursive: true, force: true });
}
