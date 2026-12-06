import { access, readFile } from "node:fs/promises";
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

async function pathExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

const requiredCliPackageOs = ["ubuntu-24.04", "macos-15", "windows-2025"];

export function validateAutomationDocuments({ ci, docs, release }) {
  const errors = [];
  const ciText = JSON.stringify(ci ?? {});
  const docsText = JSON.stringify(docs ?? {});
  const releaseText = JSON.stringify(release ?? {});
  const allText = `${ciText}\n${docsText}\n${releaseText}`;

  const ciOn = record(record(ci).on);
  const ciJobs = record(record(ci).jobs);
  const qualityJob = record(ciJobs.quality);
  const qualityText = JSON.stringify(qualityJob);
  requireCondition(errors, Boolean(ciOn.pull_request), "GitHub CI 必须检查 Pull Request");
  requireCondition(errors, Boolean(ciOn.push), "GitHub CI 必须检查 main 推送");
  requireCondition(
    errors,
    qualityText.includes("pnpm install --frozen-lockfile --config.confirm-modules-purge=false") &&
      qualityText.includes("pnpm check"),
    "GitHub CI 质量门禁必须安装冻结锁文件并运行完整 pnpm check",
  );
  requireCondition(
    errors,
    ciText.includes('"version":11') && ciText.includes('"node-version":22'),
    "GitHub CI 必须固定 Node.js 22 与 pnpm 11",
  );
  requireCondition(
    errors,
    !/WECHAT|APP_SECRET|VSCE_PAT|MARKETPLACE|NPM_TOKEN|NODE_AUTH_TOKEN|test:integration:wechat/i.test(ciText),
    "GitHub CI 不得读取微信/Marketplace/npm 凭据或运行真实微信集成测试",
  );
  const cliPackageMatrixOs = list(record(record(record(ciJobs["cli-package"]).strategy).matrix).os);
  requireCondition(
    errors,
    requiredCliPackageOs.every((os) => cliPackageMatrixOs.includes(os)) &&
      JSON.stringify(ciJobs["cli-package"] ?? {}).includes("task cli:verify"),
    "GitHub CI 必须在 Linux/macOS/Windows 验证 npm CLI 压缩包",
  );

  const docsJobs = record(record(docs).jobs);
  requireCondition(
    errors,
    docsText.includes("task docs:verify") &&
      docsText.includes("actions/upload-pages-artifact") &&
      Boolean(docsJobs.deploy) &&
      docsText.includes("actions/deploy-pages"),
    "GitHub 文档工作流必须校验文档并部署到 GitHub Pages",
  );

  const releaseOn = record(record(release).on);
  const releaseJobs = record(record(release).jobs);
  requireCondition(
    errors,
    list(record(releaseOn.push).tags).includes("v*"),
    "GitHub Release 工作流必须由 v* 标签触发",
  );
  const publishReleaseSteps = list(record(releaseJobs["publish-release"]).steps);
  const downloadReleaseStep = publishReleaseSteps.find((step) =>
    String(record(step).uses ?? "").startsWith("actions/download-artifact@"),
  );
  const downloadReleaseWith = record(record(downloadReleaseStep).with);
  requireCondition(
    errors,
    downloadReleaseWith.pattern === "release-*" &&
      downloadReleaseWith.path === "release-assets" &&
      downloadReleaseWith["merge-multiple"] === true,
    "GitHub Release 下载发行附件时必须把 pattern/path/merge-multiple 写在 with 下",
  );
  requireCondition(
    errors,
    releaseText.includes("verify-release-assets.mjs") &&
      releaseText.includes("--draft") &&
      releaseText.includes("gh release upload") &&
      releaseText.includes("--draft=false"),
    "GitHub Release 必须先创建草稿、校验发行附件与 SHA256SUMS 并在上传后公开",
  );
  const publishNpmJob = record(releaseJobs["publish-npm"]);
  const publishNpmText = JSON.stringify(publishNpmJob);
  requireCondition(
    errors,
    JSON.stringify(releaseJobs.cli ?? {}).includes("task cli:verify") &&
      record(publishNpmJob.permissions)["id-token"] === "write" &&
      publishNpmText.includes("./cli-npm-package/elonzh-fafa-${VERSION}.tgz") &&
      publishNpmText.includes("npm publish") &&
      publishNpmText.includes("--provenance") &&
      publishNpmText.includes("--access public"),
    "GitHub Release 必须验证 CLI npm 包并通过 OIDC Trusted Publishing 发布",
  );
  requireCondition(
    errors,
    !/WECHAT|APP_SECRET|NPM_TOKEN|NODE_AUTH_TOKEN|test:integration:wechat/i.test(releaseText),
    "GitHub Release 不得引用微信凭据、静态 npm Token 或运行真实微信集成测试",
  );
  requireCondition(
    errors,
    !/electron|desktop:verify|FaFa\.app|vscode:verify|orca:verify/i.test(allText),
    "GitHub 流水线不得构建桌面应用、VS Code 扩展或 Orca 插件",
  );

  return errors;
}

export async function loadAutomationDocuments(repositoryRoot) {
  const [ci, docs, release] = await Promise.all([
    readFile(join(repositoryRoot, ".github/workflows/ci.yml"), "utf8").then((source) => parse(source)),
    readFile(join(repositoryRoot, ".github/workflows/docs.yml"), "utf8").then((source) => parse(source)),
    readFile(join(repositoryRoot, ".github/workflows/release.yml"), "utf8").then((source) => parse(source)),
  ]);
  return { ci, docs, release };
}

export async function verifyAutomation(repositoryRoot) {
  const documents = await loadAutomationDocuments(repositoryRoot);
  const errors = validateAutomationDocuments(documents);

  const legacyCnb = [".cnb.yml", "Dockerfile.cnb"];
  const remainingCnb = (
    await Promise.all(legacyCnb.map(async (path) => [path, await pathExists(join(repositoryRoot, path))]))
  )
    .filter(([, exists]) => exists)
    .map(([path]) => path);
  requireCondition(
    errors,
    remainingCnb.length === 0,
    `迁移到 GitHub 后不得保留 CNB 专属配置：${remainingCnb.join(", ")}`,
  );

  const rootManifest = JSON.parse(await readFile(join(repositoryRoot, "package.json"), "utf8"));
  const checkScript = String(record(rootManifest.scripts).check ?? "");
  requireCondition(
    errors,
    checkScript.indexOf("pnpm build") !== -1 &&
      checkScript.indexOf("pnpm build") < checkScript.indexOf("pnpm test"),
    "全库检查必须在测试前构建 workspace 产物",
  );

  const taskfile = parse(await readFile(join(repositoryRoot, "Taskfile.yml"), "utf8"));
  const tasks = record(taskfile.tasks);
  for (const name of [
    "desktop:build",
    "desktop:package",
    "desktop:verify",
    "desktop:dist",
    "app:install:cli",
    "app:uninstall:cli",
    "vscode:build",
    "vscode:package",
    "vscode:verify",
    "orca:build",
    "orca:verify",
    "orca:dev",
    "orca:stage",
  ]) {
    requireCondition(errors, !(name in tasks), `Taskfile 不得保留已移除入口任务 ${name}`);
  }
  requireCondition(
    errors,
    list(record(tasks["cli:verify"]).deps).includes("cli:build"),
    "CLI npm 打包验证必须先构建 workspace 依赖",
  );
  return errors;
}
