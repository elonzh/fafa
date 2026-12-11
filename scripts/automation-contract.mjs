import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";

function record(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

function asArray(value) {
  if (Array.isArray(value)) return value;
  return typeof value === "string" && value.length > 0 ? [value] : [];
}

function requireCondition(errors, condition, message) {
  if (!condition) errors.push(message);
}

function findRunStepIndex(steps, matcher) {
  return steps.findIndex((step) => {
    const run = String(record(step).run ?? "");
    return run
      .split("\n")
      .map((line) => line.trim())
      .some((line) => !line.startsWith("#") && !line.startsWith("echo ") && matcher(line));
  });
}

function hasActionStep(steps, prefix, predicate = () => true) {
  return steps.some((step) => {
    const entry = record(step);
    return String(entry.uses ?? "").startsWith(prefix) && predicate(entry);
  });
}

async function pathExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export function validateAutomationDocuments({ ci, docs, release }) {
  const errors = [];
  const ciDoc = record(ci);
  const docsDoc = record(docs);
  const releaseDoc = record(release);
  const ciText = JSON.stringify(ciDoc);
  const docsText = JSON.stringify(docsDoc);
  const releaseText = JSON.stringify(releaseDoc);
  const allText = `${ciText}\n${docsText}\n${releaseText}`;

  // --- CI workflow ---
  const ciOn = record(ciDoc.on);
  const ciJobs = record(ciDoc.jobs);
  const ciJobNames = Object.keys(ciJobs);
  const qualityJob = record(ciJobs.quality);
  const qualitySteps = list(qualityJob.steps);
  requireCondition(
    errors,
    list(record(ciOn.pull_request).branches).includes("main"),
    "GitHub CI 必须检查指向 main 的 Pull Request",
  );
  requireCondition(errors, list(record(ciOn.push).branches).includes("main"), "GitHub CI 必须检查 main 推送");
  requireCondition(
    errors,
    ciJobNames.length === 1 && ciJobNames[0] === "quality" && qualityJob["runs-on"] === "ubuntu-24.04",
    "GitHub CI 必须使用单一 ubuntu-24.04 quality 作业",
  );
  requireCondition(
    errors,
    record(ciDoc.permissions).contents === "read" &&
      hasActionStep(
        qualitySteps,
        "actions/checkout@",
        (step) => record(step.with)["persist-credentials"] === false,
      ),
    "GitHub CI 必须仅持有只读权限并禁用 checkout 持久化凭据",
  );
  requireCondition(
    errors,
    hasActionStep(qualitySteps, "pnpm/action-setup@", (step) => Number(record(step.with).version) === 11) &&
      hasActionStep(
        qualitySteps,
        "actions/setup-node@",
        (step) => Number(record(step.with)["node-version"]) === 22,
      ),
    "GitHub CI 必须固定 Node.js 22 与 pnpm 11",
  );
  const installIdx = findRunStepIndex(
    qualitySteps,
    (line) => line === "pnpm install --frozen-lockfile --config.confirm-modules-purge=false",
  );
  const checkIdx = findRunStepIndex(qualitySteps, (line) => line === "pnpm check");
  const verifyIdx = findRunStepIndex(qualitySteps, (line) => line === "task cli:verify");
  requireCondition(
    errors,
    installIdx !== -1 && checkIdx > installIdx && verifyIdx > checkIdx,
    "GitHub CI 质量门禁必须按顺序安装冻结锁文件、运行完整 pnpm check 并执行 task cli:verify",
  );
  requireCondition(
    errors,
    !/WECHAT|APP_SECRET|VSCE_PAT|MARKETPLACE|NPM_TOKEN|NODE_AUTH_TOKEN|test:integration:wechat/i.test(ciText),
    "GitHub CI 不得读取微信/Marketplace/npm 凭据或运行真实微信集成测试",
  );

  // --- Documentation workflow ---
  const docsJobs = record(docsDoc.jobs);
  const docsBuildJob = record(docsJobs.build);
  const docsBuildSteps = list(docsBuildJob.steps);
  const docsDeployJob = record(docsJobs.deploy);
  const docsDeploySteps = list(docsDeployJob.steps);
  const docsConcurrency = record(docsDoc.concurrency);
  requireCondition(
    errors,
    String(docsConcurrency.group ?? "").includes("pull_request") &&
      String(docsConcurrency.group ?? "").includes("github-pages"),
    "GitHub 文档工作流必须将 PR 构建与 github-pages 生产并发组隔离",
  );
  requireCondition(
    errors,
    record(docsBuildJob.env).FAFA_DOCS_BASE === "/fafa/" &&
      findRunStepIndex(docsBuildSteps, (line) => line === "task docs:verify") !== -1 &&
      record(docsBuildJob.permissions).contents === "read" &&
      !("pages" in record(docsBuildJob.permissions)),
    "GitHub 文档构建作业必须使用只读权限和 FAFA_DOCS_BASE=/fafa/ 并运行 task docs:verify",
  );
  const uploadPagesStep = docsBuildSteps.find((step) =>
    String(record(step).uses ?? "").startsWith("actions/upload-pages-artifact@"),
  );
  const deployIf = String(docsDeployJob.if ?? "");
  requireCondition(
    errors,
    Boolean(uploadPagesStep) &&
      String(record(uploadPagesStep).if ?? "").includes("pull_request") &&
      asArray(docsDeployJob.needs).includes("build") &&
      deployIf.includes("pull_request") &&
      deployIf.includes("refs/heads/main") &&
      record(docsDeployJob.permissions).pages === "write" &&
      hasActionStep(docsDeploySteps, "actions/deploy-pages@"),
    "GitHub 文档工作流必须仅对非 PR 的 main 运行上传并部署到 GitHub Pages",
  );

  // --- Release workflow ---
  const releaseOn = record(releaseDoc.on);
  const releaseJobs = record(releaseDoc.jobs);
  const validateJob = record(releaseJobs.validate);
  const validateSteps = list(validateJob.steps);
  const cliJob = record(releaseJobs.cli);
  const cliSteps = list(cliJob.steps);
  const publishReleaseJob = record(releaseJobs["publish-release"]);
  const publishReleaseSteps = list(publishReleaseJob.steps);
  const publishNpmJob = record(releaseJobs["publish-npm"]);
  const publishNpmSteps = list(publishNpmJob.steps);

  requireCondition(
    errors,
    list(record(releaseOn.push).tags).includes("v*"),
    "GitHub Release 工作流必须由 v* 标签触发",
  );
  requireCondition(
    errors,
    record(validateJob.permissions).contents === "read" &&
      !("id-token" in record(validateJob.permissions)) &&
      hasActionStep(
        validateSteps,
        "actions/checkout@",
        (step) => record(step.with)["persist-credentials"] === false,
      ) &&
      findRunStepIndex(validateSteps, (line) => line === "pnpm check") !== -1,
    "GitHub Release 质量门禁作业必须仅持有只读权限、禁用持久化凭据并运行 pnpm check",
  );
  requireCondition(
    errors,
    asArray(cliJob.needs).includes("validate") &&
      record(cliJob.permissions).contents === "read" &&
      hasActionStep(
        cliSteps,
        "actions/checkout@",
        (step) =>
          String(record(step.with).ref ?? "") === "${{ needs.validate.outputs.commit }}" &&
          record(step.with)["persist-credentials"] === false,
      ) &&
      findRunStepIndex(cliSteps, (line) => line === "task cli:verify") !== -1 &&
      findRunStepIndex(cliSteps, (line) => line.includes("scripts/verify-release-assets.mjs")) !== -1,
    "GitHub Release CLI 构建作业必须在只读权限下按不可变提交 SHA 校验 npm 包并生成 SHA256SUMS",
  );
  const downloadReleaseStep = publishReleaseSteps.find((step) =>
    String(record(step).uses ?? "").startsWith("actions/download-artifact@"),
  );
  const downloadReleaseWith = record(record(downloadReleaseStep).with);
  const publishReleaseScript = publishReleaseSteps.map((step) => String(record(step).run ?? "")).join("\n");
  const draftIdx = publishReleaseScript.indexOf("gh release create");
  const uploadIdx = publishReleaseScript.indexOf("gh release upload");
  const editPublicIdx = publishReleaseScript.indexOf("gh release edit");
  const publishReleaseHasRepo = publishReleaseSteps.some(
    (step) => String(record(record(step).env).GH_REPO ?? "") === "${{ github.repository }}",
  );
  const publishNpmHasRepo = publishNpmSteps.some(
    (step) => String(record(record(step).env).GH_REPO ?? "") === "${{ github.repository }}",
  );
  requireCondition(
    errors,
    asArray(publishReleaseJob.needs).includes("validate") &&
      asArray(publishReleaseJob.needs).includes("cli") &&
      record(publishReleaseJob.permissions).contents === "write" &&
      !hasActionStep(publishReleaseSteps, "actions/checkout@") &&
      publishReleaseHasRepo &&
      downloadReleaseWith.name === "release-cli-npm" &&
      downloadReleaseWith.path === "release-assets" &&
      publishReleaseScript.includes("--draft") &&
      publishReleaseScript.includes("--draft=false") &&
      draftIdx !== -1 &&
      uploadIdx > draftIdx &&
      editPublicIdx > uploadIdx,
    "GitHub Release 必须先创建草稿、校验附件与 SHA256SUMS 并在上传后按顺序公开",
  );

  const publishNpmNeeds = asArray(publishNpmJob.needs);
  const publishNpmScript = publishNpmSteps.map((step) => String(record(step).run ?? "")).join("\n");
  requireCondition(
    errors,
    publishNpmNeeds.includes("validate") &&
      publishNpmNeeds.includes("publish-release") &&
      record(publishNpmJob.permissions)["id-token"] === "write" &&
      record(publishNpmJob.permissions).contents === "read" &&
      publishNpmHasRepo &&
      publishNpmScript.includes("gh release download") &&
      publishNpmScript.includes("sha256sum -c SHA256SUMS") &&
      publishNpmScript.includes("dist.integrity") &&
      publishNpmScript.includes("./cli-npm-package/elonzh-fafa-${VERSION}.tgz") &&
      publishNpmScript.includes("npm publish") &&
      publishNpmScript.includes("--provenance") &&
      publishNpmScript.includes("--access public"),
    "GitHub Release 必须在公开后通过 OIDC Trusted Publishing 发布 CLI npm 包，并支持从已公开 Release 校验恢复",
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
  const cliVerifyDeps = list(record(tasks["cli:verify"]).deps);
  requireCondition(
    errors,
    cliVerifyDeps.includes("app:build") &&
      !(cliVerifyDeps.includes("cli:build") && cliVerifyDeps.includes("web:build")),
    "CLI npm 打包验证必须通过单一 app:build 任务统一拓扑构建，避免并发清理共享包",
  );
  return errors;
}
