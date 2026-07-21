import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";

function record(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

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

export async function validateReleaseRepository(repositoryRoot) {
  const errors = [];
  const readJson = async (path) => JSON.parse(await readFile(join(repositoryRoot, path), "utf8"));
  const rootManifest = await readJson("package.json");
  const manifestPaths = await workspaceManifestPaths(repositoryRoot);
  const manifests = await Promise.all(manifestPaths.map(async (path) => [path, await readJson(path)]));
  for (const [path, manifest] of manifests) {
    requireCondition(errors, manifest.version === rootManifest.version, `${path} 版本与根版本不一致`);
  }

  const releaseManifest = await readJson(".release-please-manifest.json");
  requireCondition(
    errors,
    releaseManifest["."] === rootManifest.version,
    "Release Please manifest 版本必须等于根版本",
  );
  const releaseConfig = await readJson("release-please-config.json");
  const rootRelease = record(record(releaseConfig.packages)["."]);
  requireCondition(
    errors,
    rootRelease["release-type"] === "node",
    "Release Please 必须使用 node release type",
  );
  requireCondition(errors, rootRelease.draft === true, "Release Please 必须先创建草稿 Release");
  requireCondition(errors, rootRelease["include-v-in-tag"] === true, "Release 标签必须包含 v 前缀");
  requireCondition(errors, rootRelease["include-component-in-tag"] === false, "单根组件标签不得包含组件名");
  requireCondition(
    errors,
    rootRelease["bump-minor-pre-major"] === true,
    "1.0 前的破坏性变更必须保持在 0.x 版本线",
  );
  const extraFiles = new Set(
    list(rootRelease["extra-files"]).map((entry) => (typeof entry === "string" ? entry : record(entry).path)),
  );
  for (const path of manifestPaths) {
    requireCondition(errors, extraFiles.has(path), `Release Please extra-files 缺少 ${path}`);
  }
  const formatterConfig = await readJson(".oxfmtrc.json");
  requireCondition(
    errors,
    list(formatterConfig.ignorePatterns).includes("CHANGELOG.md"),
    "Release Please 生成的 CHANGELOG.md 必须排除格式重排",
  );

  const workflow = parse(await readFile(join(repositoryRoot, ".github/workflows/release.yml"), "utf8"));
  const workflowOn = record(workflow.on);
  const jobs = record(workflow.jobs);
  requireCondition(
    errors,
    list(record(workflowOn.push).branches).includes("main"),
    "Release 必须监听 main 推送",
  );
  requireCondition(
    errors,
    record(record(workflowOn.workflow_dispatch).inputs).tag !== undefined,
    "Release 手动恢复入口必须接受 tag",
  );
  requireCondition(
    errors,
    JSON.stringify(workflow.permissions) === JSON.stringify({ contents: "read" }),
    "Release 工作流默认权限必须只有 contents: read",
  );

  const releasePlease = record(jobs["release-please"]);
  const releasePermissions = record(releasePlease.permissions);
  requireCondition(
    errors,
    releasePermissions.contents === "write" &&
      releasePermissions["pull-requests"] === "write" &&
      releasePermissions.issues === "write",
    "Release Please 作业缺少最小写权限",
  );
  requireCondition(
    errors,
    JSON.stringify(releasePlease).includes("googleapis/release-please-action@v4"),
    "Release Please 作业缺少官方 v4 Action",
  );

  const workflowText = JSON.stringify(workflow);
  for (const marker of [
    "gh release view",
    "isDraft",
    "macos-15",
    "macos-15-intel",
    "ubuntu-24.04",
    "windows-2025",
    "CSC_LINK",
    "CSC_KEY_PASSWORD",
    "APPLE_API_KEY_P8",
    "APPLE_API_KEY_ID",
    "APPLE_API_ISSUER",
    "codesign --verify --deep --strict",
    "spctl --assess",
    "xcrun stapler validate",
    "verify-release-assets.mjs",
    "SHA256SUMS",
    "gh release upload",
    "--draft=false",
    "--latest",
    "VSCE_PAT",
  ]) {
    requireCondition(errors, workflowText.includes(marker), `Release 工作流缺少 ${marker}`);
  }
  requireCondition(errors, !/WECHAT|APP_SECRET/i.test(workflowText), "Release 工作流不得引用微信凭据");

  const cliSource = await readFile(join(repositoryRoot, "apps/cli/src/index.ts"), "utf8");
  const desktopManifest = await readJson("apps/desktop/package.json");
  const desktopVerifier = await readFile(
    join(repositoryRoot, "apps/desktop/scripts/verify-package.mjs"),
    "utf8",
  );
  const vscodeVerifier = await readFile(
    join(repositoryRoot, "apps/vscode/scripts/verify-package.mjs"),
    "utf8",
  );
  requireCondition(errors, cliSource.includes("cliManifest.version"), "CLI 版本必须来自自身 manifest");
  requireCondition(errors, !cliSource.includes('.version("0.1.0")'), "CLI 不得硬编码版本");
  requireCondition(
    errors,
    desktopVerifier.includes("desktopManifest.version"),
    "桌面验证器必须读取 manifest 版本",
  );
  requireCondition(errors, !desktopVerifier.includes('!== "0.1.0"'), "桌面验证器不得硬编码版本");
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
  for (const script of ["package:mac", "dist:mac"]) {
    requireCondition(
      errors,
      String(record(desktopManifest.scripts)[script]).includes("--publish never"),
      `桌面 ${script} 必须禁用 electron-builder 隐式发布`,
    );
  }

  return errors;
}
