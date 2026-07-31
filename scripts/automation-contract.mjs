import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";

export const AUTOMATION_ACTION_VERSIONS = Object.freeze({
  checkout: "v7",
  configurePages: "v6",
  pnpmSetup: "v6",
  setupNode: "v7",
  uploadPagesArtifact: "v5",
});

function record(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

function stepText(job) {
  return JSON.stringify(list(record(job).steps));
}

function requireCondition(errors, condition, message) {
  if (!condition) errors.push(message);
}

function validateSetup(errors, job, name) {
  const steps = stepText(job);
  for (const marker of [
    `actions/checkout@${AUTOMATION_ACTION_VERSIONS.checkout}`,
    `pnpm/action-setup@${AUTOMATION_ACTION_VERSIONS.pnpmSetup}`,
    `actions/setup-node@${AUTOMATION_ACTION_VERSIONS.setupNode}`,
    '"version":11',
    '"node-version":22',
    "pnpm install --frozen-lockfile --config.confirm-modules-purge=false",
  ]) {
    requireCondition(errors, steps.includes(marker), `${name} 缺少 ${marker}`);
  }
}

export function validateAutomationDocuments({ ci, docs, dependabot }) {
  const errors = [];
  const ciOn = record(ci.on);
  const ciJobs = record(ci.jobs);
  const ciPermissions = record(ci.permissions);

  requireCondition(errors, list(record(ciOn.push).branches).includes("main"), "CI 必须监听 main 推送");
  requireCondition(
    errors,
    list(record(ciOn.pull_request).branches).includes("main"),
    "CI 必须检查指向 main 的 Pull Request",
  );
  requireCondition(errors, "workflow_dispatch" in ciOn, "CI 必须支持手动运行");
  requireCondition(
    errors,
    Object.keys(ciPermissions).length === 1 && ciPermissions.contents === "read",
    "CI 默认权限必须只有 contents: read",
  );
  requireCondition(
    errors,
    record(ci.concurrency)["cancel-in-progress"] === true,
    "CI 必须取消同分支过期运行",
  );
  requireCondition(
    errors,
    record(ciJobs.quality)["runs-on"] === "ubuntu-24.04",
    "quality 必须使用 ubuntu-24.04",
  );
  requireCondition(errors, !("desktop-package" in ciJobs), "CI 不得保留桌面打包作业");
  const vscodeMatrix = list(record(record(record(ciJobs["vscode-package"]).strategy).matrix).os);
  for (const runner of ["macos-15", "macos-15-intel", "ubuntu-24.04", "windows-2025"]) {
    requireCondition(errors, vscodeMatrix.includes(runner), `VSIX 矩阵缺少 ${runner}`);
  }
  for (const [name, job] of [
    ["quality", ciJobs.quality],
    ["vscode-package", ciJobs["vscode-package"]],
  ]) {
    validateSetup(errors, job, `CI ${name}`);
  }
  const ciText = JSON.stringify(ci);
  requireCondition(
    errors,
    !/WECHAT|APP_SECRET|test:integration:wechat/i.test(ciText),
    "CI 不得读取微信凭据或运行真实微信测试",
  );
  requireCondition(errors, !/electron|desktop:verify|FaFa\.app/i.test(ciText), "CI 不得构建桌面应用");

  const docsOn = record(docs.on);
  const docsJobs = record(docs.jobs);
  const docsPermissions = record(docs.permissions);
  requireCondition(
    errors,
    list(record(docsOn.push).branches).includes("main"),
    "文档工作流必须监听 main 推送",
  );
  requireCondition(
    errors,
    list(record(docsOn.pull_request).branches).includes("main"),
    "文档工作流必须在 Pull Request 构建",
  );
  requireCondition(errors, "workflow_dispatch" in docsOn, "文档工作流必须支持手动部署");
  requireCondition(
    errors,
    Object.keys(docsPermissions).length === 1 && docsPermissions.contents === "read",
    "文档工作流默认权限必须只有 contents: read",
  );
  const docsBuildPermissions = record(record(docsJobs.build).permissions);
  requireCondition(
    errors,
    Object.keys(docsBuildPermissions).length === 2 &&
      docsBuildPermissions.contents === "read" &&
      docsBuildPermissions.pages === "write",
    "文档 build 必须具有 contents: read 与 pages: write",
  );
  validateSetup(errors, docsJobs.build, "文档 build");
  const docsBuild = stepText(docsJobs.build);
  requireCondition(
    errors,
    record(docsJobs.build).env?.FAFA_DOCS_BASE === "/fafa/",
    "文档构建必须设置 /fafa/ base",
  );
  requireCondition(errors, docsBuild.includes("task docs:verify"), "文档工作流必须运行 docs:verify");
  requireCondition(
    errors,
    docsBuild.includes(`actions/configure-pages@${AUTOMATION_ACTION_VERSIONS.configurePages}`),
    `文档构建缺少 configure-pages@${AUTOMATION_ACTION_VERSIONS.configurePages}`,
  );
  requireCondition(
    errors,
    docsBuild.includes(`actions/upload-pages-artifact@${AUTOMATION_ACTION_VERSIONS.uploadPagesArtifact}`),
    `文档构建缺少 upload-pages-artifact@${AUTOMATION_ACTION_VERSIONS.uploadPagesArtifact}`,
  );
  requireCondition(errors, docsBuild.includes("apps/docs/build"), "文档构建必须上传 Docusaurus build 目录");
  const deploy = record(docsJobs.deploy);
  const deployPermissions = record(deploy.permissions);
  requireCondition(
    errors,
    deployPermissions.pages === "write" && deployPermissions["id-token"] === "write",
    "Pages deploy 必须具有 pages: write 与 id-token: write",
  );
  requireCondition(
    errors,
    stepText(deploy).includes("actions/deploy-pages@v4"),
    "Pages deploy 缺少 deploy-pages@v4",
  );
  requireCondition(errors, String(deploy.if).includes("pull_request"), "Pages deploy 必须排除 Pull Request");

  const updates = list(dependabot.updates);
  for (const ecosystem of ["npm", "github-actions"]) {
    const update = updates.find((entry) => record(entry)["package-ecosystem"] === ecosystem);
    requireCondition(errors, Boolean(update), `Dependabot 缺少 ${ecosystem}`);
    requireCondition(
      errors,
      record(record(update).schedule).interval === "weekly",
      `${ecosystem} 必须每周检查`,
    );
  }

  return errors;
}

export async function loadAutomationDocuments(repositoryRoot) {
  const readYaml = async (path) => parse(await readFile(join(repositoryRoot, path), "utf8"));
  return {
    ci: await readYaml(".github/workflows/ci.yml"),
    docs: await readYaml(".github/workflows/docs.yml"),
    dependabot: await readYaml(".github/dependabot.yml"),
  };
}

export async function verifyAutomation(repositoryRoot) {
  const errors = validateAutomationDocuments(await loadAutomationDocuments(repositoryRoot));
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
  ]) {
    requireCondition(errors, !(name in tasks), `Taskfile 不得保留桌面任务 ${name}`);
  }
  requireCondition(
    errors,
    list(record(tasks["vscode:verify"]).deps).includes("vscode:build"),
    "VSIX 验证必须先构建 workspace 依赖",
  );
  requireCondition(
    errors,
    stepText({ steps: record(tasks["vscode:build"]).cmds }).includes("fafa-vscode..."),
    "VSIX 构建必须包含 workspace 依赖",
  );
  return errors;
}
