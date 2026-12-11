import { access, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

function check(errors, condition, message) {
  if (!condition) errors.push(message);
}

async function workspaceManifestPaths(repositoryRoot) {
  const paths = [];
  for (const parent of ["apps", "packages"]) {
    const entries = await readdir(join(repositoryRoot, parent), { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) paths.push(`${parent}/${entry.name}/package.json`);
    }
  }
  return paths.sort();
}

async function pathExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function validateReleaseRepository(repositoryRoot) {
  const errors = [];
  const readJson = async (path) => JSON.parse(await readFile(join(repositoryRoot, path), "utf8"));
  const rootManifest = await readJson("package.json");
  const manifestPaths = await workspaceManifestPaths(repositoryRoot);

  for (const forbidden of [
    "apps/desktop/package.json",
    "apps/vscode/package.json",
    "apps/orca/package.json",
  ]) {
    check(errors, !manifestPaths.includes(forbidden), `不得保留已移除 workspace：${forbidden}`);
  }

  const manifests = await Promise.all(manifestPaths.map(async (path) => [path, await readJson(path)]));
  for (const [path, manifest] of manifests) {
    check(errors, manifest.version === rootManifest.version, `${path} 版本与根版本不一致`);
  }

  const cliPackageLib = await readFile(join(repositoryRoot, "apps/cli/scripts/package-lib.mjs"), "utf8");
  check(errors, cliPackageLib.includes('"@elonzh/fafa"'), "CLI npm 打包配置必须声明正式包名 @elonzh/fafa");

  for (const path of [".release-please-manifest.json", "release-please-config.json"]) {
    check(errors, !(await pathExists(join(repositoryRoot, path))), `仓库不得保留 ${path}`);
  }

  const cliProgramSource = await readFile(join(repositoryRoot, "apps/cli/src/program.ts"), "utf8");
  check(errors, cliProgramSource.includes("cliManifest.version"), "CLI 版本必须来自自身 manifest");
  return errors;
}
