import { access, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";
import { expectedReleaseAssets } from "./release-assets.mjs";

function list(value) {
  return Array.isArray(value) ? value : [];
}

function requireCondition(errors, condition, message) {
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
  requireCondition(
    errors,
    !manifestPaths.includes("apps/desktop/package.json"),
    "仓库不得保留桌面 workspace",
  );
  const manifests = await Promise.all(manifestPaths.map(async (path) => [path, await readJson(path)]));
  for (const [path, manifest] of manifests) {
    requireCondition(errors, manifest.version === rootManifest.version, `${path} 版本与根版本不一致`);
  }

  const releaseAssets = expectedReleaseAssets(rootManifest.version);
  for (const target of ["darwin-arm64", "darwin-x64", "linux-x64", "win32-x64"]) {
    requireCondition(
      errors,
      releaseAssets.some((asset) => asset.endsWith(`-${target}.vsix`)),
      `正式发行物清单缺少 ${target}`,
    );
  }
  requireCondition(errors, releaseAssets.length === 4, "正式发行物必须恰好包含四个平台 VSIX");

  const releaseWorkflow = parse(
    await readFile(join(repositoryRoot, ".github/workflows/release.yml"), "utf8"),
  );
  const releaseText = JSON.stringify(releaseWorkflow);
  requireCondition(
    errors,
    releaseText.includes("verify-release-assets.mjs") &&
      releaseText.includes("--draft") &&
      releaseText.includes("gh release upload") &&
      releaseText.includes("--draft=false"),
    "GitHub Release 必须执行草稿创建、四平台附件校验上传与公开门禁",
  );
  requireCondition(
    errors,
    releaseText.includes('"id-token":"write"') &&
      releaseText.includes("npm publish") &&
      releaseText.includes("--provenance"),
    "GitHub Release 必须通过 OIDC Trusted Publishing 发布 CLI npm 包",
  );
  requireCondition(
    errors,
    !/WECHAT|APP_SECRET|NPM_TOKEN|NODE_AUTH_TOKEN/i.test(releaseText),
    "GitHub Release 不得引用微信凭据或静态 npm Token",
  );

  const cliPackageLib = await readFile(join(repositoryRoot, "apps/cli/scripts/package-lib.mjs"), "utf8");
  requireCondition(
    errors,
    cliPackageLib.includes('"@elonzh/fafa"'),
    "CLI npm 打包配置必须声明正式包名 @elonzh/fafa",
  );

  const formatterConfig = await readJson(".oxfmtrc.json");
  requireCondition(
    errors,
    !list(formatterConfig.ignorePatterns).includes("CHANGELOG.md"),
    "没有自动生成 CHANGELOG 时不得排除其格式检查",
  );
  for (const path of [".release-please-manifest.json", "release-please-config.json"]) {
    requireCondition(errors, !(await pathExists(join(repositoryRoot, path))), `仓库不得保留 ${path}`);
  }

  const cliProgramSource = await readFile(join(repositoryRoot, "apps/cli/src/program.ts"), "utf8");
  const vscodeVerifier = await readFile(
    join(repositoryRoot, "apps/vscode/scripts/verify-package.mjs"),
    "utf8",
  );
  requireCondition(errors, cliProgramSource.includes("cliManifest.version"), "CLI 版本必须来自自身 manifest");
  requireCondition(errors, !cliProgramSource.includes('.version("0.1.0")'), "CLI 不得硬编码版本");
  requireCondition(
    errors,
    vscodeVerifier.includes("pathToFileURL(mathJaxRoot).href"),
    "VSIX MathJax 验证器必须把本地目录转换为 file URL",
  );
  requireCondition(
    errors,
    !vscodeVerifier.includes("paths: { mathjax: mathJaxRoot }"),
    "VSIX MathJax 验证器不得把 Windows 本地路径当作 URL",
  );
  return errors;
}
