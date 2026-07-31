import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";

function record(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

function pipelineText(pipeline) {
  return JSON.stringify(pipeline);
}

function requireCondition(errors, condition, message) {
  if (!condition) errors.push(message);
}

function usesAmd64Runner(pipeline) {
  const tags = record(record(pipeline).runner).tags;
  return tags === "cnb:arch:amd64" || list(tags).includes("cnb:arch:amd64");
}

function usesNode22(pipeline, buildImageSource) {
  const docker = record(record(pipeline).docker);
  if (/^node:22(?:\b|[-.])/.test(String(docker.image ?? ""))) return true;
  const build = record(docker.build);
  return build.dockerfile === "Dockerfile.cnb" && /^FROM\s+node:22(?:\b|[-.])/m.test(buildImageSource);
}

function letsCnbStageDockerfile(pipeline) {
  const docker = record(record(pipeline).docker);
  if (!("build" in docker)) return true;
  const build = record(docker.build);
  return build.dockerfile === "Dockerfile.cnb" && !("by" in build) && !("versionBy" in build);
}

function validatesPnpm11(pipeline, buildImageSource) {
  const text = pipelineText(pipeline);
  return /pnpm@11(?:\b|[-.])/.test(buildImageSource) && text.includes("pnpm --version");
}

function validatesDependenciesAndQuality(pipeline) {
  const text = pipelineText(pipeline);
  return (
    text.includes("pnpm install --frozen-lockfile --config.confirm-modules-purge=false") &&
    text.includes("pnpm check")
  );
}

function isSensitive(pipeline) {
  const text = pipelineText(pipeline);
  return (
    list(record(pipeline).imports).length > 0 ||
    /WECHAT|APP_SECRET|VSCE_PAT|MARKETPLACE|test:integration:wechat/i.test(text)
  );
}

function validatesLinuxVsix(pipeline) {
  const text = pipelineText(pipeline);
  return (
    text.includes("pnpm --filter fafa-vscode... build") &&
    text.includes("pnpm --dir apps/vscode package:verify") &&
    text.includes("linux-x64.vsix")
  );
}

function uploadsBuildAttachments(pipeline) {
  const text = pipelineText(pipeline);
  return (
    text.includes("cnbcool/attachments:latest") &&
    text.includes("fafa-vscode-${FAFA_VERSION}-linux-x64.vsix") &&
    text.includes("fafa-docs-${CNB_COMMIT_SHORT}.tar.gz")
  );
}

const releaseTargets = ["darwin-arm64", "darwin-x64", "linux-x64", "win32-x64"];

function usesReleaseRunner(pipeline, target) {
  const runner = record(record(pipeline).runner);
  const tags = list(runner.tags).length > 0 ? list(runner.tags) : [runner.tags];
  if (target === "linux-x64") return tags.includes("cnb:arch:amd64");
  return runner.namespace === "group" && tags.includes(`fafa:${target}`);
}

function buildsNativeReleaseTarget(pipeline, target) {
  const text = pipelineText(pipeline);
  return (
    usesReleaseRunner(pipeline, target) &&
    text.includes(`verify-release-environment.mjs ${target}`) &&
    text.includes("pnpm install --frozen-lockfile --config.confirm-modules-purge=false") &&
    text.includes("pnpm check") &&
    text.includes("pnpm --dir apps/vscode package:verify") &&
    text.includes(`fafa-vscode-\${FAFA_VERSION}-${target}.vsix`) &&
    text.includes('"type":"cnb:resolve"') &&
    text.includes(`fafa-release-${target}`)
  );
}

function coordinatesRelease(pipeline) {
  const text = pipelineText(pipeline);
  const awaitsEveryTarget = releaseTargets.every(
    (target) => text.includes('"type":"cnb:await"') && text.includes(`fafa-release-${target}`),
  );
  const requiredSteps = [
    "cnbcool/attachments:latest",
    '"commit":"$CNB_COMMIT"',
    "collect-release-assets.mjs",
    "verify-release-assets.mjs release/assets ${FAFA_VERSION}",
    "cnbcool/changelog",
    "cnb-release.mjs create-draft",
    "cnb-release.mjs upload-release",
    "cnb-release.mjs publish",
  ];
  const ordered = [
    "cnb-release.mjs create-draft",
    "cnb-release.mjs upload-release",
    "cnb-release.mjs publish",
  ].map((marker) => text.indexOf(marker));
  return (
    awaitsEveryTarget &&
    requiredSteps.every((marker) => text.includes(marker)) &&
    ordered.every((index) => index >= 0) &&
    ordered[0] < ordered[1] &&
    ordered[1] < ordered[2]
  );
}

export function validateAutomationDocuments(cnb, { buildImageSource = "" } = {}) {
  const errors = [];
  const main = record(record(cnb).main);
  const pullRequestPipelines = list(main.pull_request);
  const pushPipelines = list(main.push);

  requireCondition(errors, pullRequestPipelines.length > 0, "CNB 必须检查指向 main 的 Pull Request");
  requireCondition(errors, pushPipelines.length > 0, "CNB 必须监听 main 推送");

  for (const pipeline of pullRequestPipelines) {
    requireCondition(errors, usesAmd64Runner(pipeline), "CNB PR 流水线必须使用 Linux amd64 runner");
    requireCondition(errors, usesNode22(pipeline, buildImageSource), "CNB 流水线必须使用 Node.js 22 镜像");
    requireCondition(errors, validatesPnpm11(pipeline, buildImageSource), "CNB 流水线必须固定并验证 pnpm 11");
    requireCondition(
      errors,
      validatesDependenciesAndQuality(pipeline),
      "CNB PR 流水线必须安装冻结锁文件并运行完整质量门禁",
    );
    requireCondition(errors, !isSensitive(pipeline), "CNB PR 流水线不得导入密钥或运行真实微信集成测试");
    requireCondition(
      errors,
      letsCnbStageDockerfile(pipeline),
      "CNB Dockerfile 不得重复声明为额外构建上下文文件",
    );
  }

  const completePush = pushPipelines.find(
    (pipeline) =>
      usesAmd64Runner(pipeline) &&
      usesNode22(pipeline, buildImageSource) &&
      validatesPnpm11(pipeline, buildImageSource) &&
      validatesDependenciesAndQuality(pipeline),
  );
  requireCondition(errors, Boolean(completePush), "CNB main 推送必须运行完整质量门禁");
  requireCondition(errors, pushPipelines.some(validatesLinuxVsix), "CNB main 推送必须构建并验证 Linux VSIX");
  requireCondition(
    errors,
    pushPipelines.some(uploadsBuildAttachments),
    "CNB main 推送必须上传 VSIX 与文档构建附件",
  );
  requireCondition(
    errors,
    pushPipelines.every((pipeline) => !isSensitive(pipeline)),
    "CNB main 构建不得读取微信或 Marketplace 凭据",
  );
  requireCondition(
    errors,
    pushPipelines.every(letsCnbStageDockerfile),
    "CNB Dockerfile 不得重复声明为额外构建上下文文件",
  );

  const fallback = record(record(cnb).$);
  const tagPipelines = list(fallback.tag_push);
  const nativeReleasePipelines = releaseTargets.map((target) =>
    tagPipelines.find((pipeline) => buildsNativeReleaseTarget(pipeline, target)),
  );
  const releaseCoordinators = tagPipelines.filter(coordinatesRelease);
  requireCondition(
    errors,
    tagPipelines.length === 5,
    "CNB tag 推送必须配置四个平台构建流水线与一个发布协调器",
  );
  requireCondition(
    errors,
    nativeReleasePipelines.every(Boolean),
    "CNB tag 推送必须在目标系统分别构建并验证四个平台 VSIX",
  );
  requireCondition(
    errors,
    releaseCoordinators.length === 1,
    "CNB 发布协调器必须等待四个平台并校验完整发行物",
  );
  requireCondition(
    errors,
    releaseCoordinators.length === 1 &&
      !pipelineText(releaseCoordinators[0]).includes('"type":"git:release"'),
    "CNB 发布协调器必须先创建草稿并在附件复核后公开 Release",
  );
  requireCondition(
    errors,
    tagPipelines.every((pipeline) => !isSensitive(pipeline)),
    "CNB tag 构建不得读取微信或 Marketplace 凭据",
  );
  requireCondition(
    errors,
    tagPipelines.every(letsCnbStageDockerfile),
    "CNB Dockerfile 不得重复声明为额外构建上下文文件",
  );
  const automationText = JSON.stringify(cnb);
  requireCondition(
    errors,
    !/electron|desktop:verify|FaFa\.app/i.test(automationText),
    "CNB 流水线不得构建桌面应用",
  );

  return errors;
}

export async function loadAutomationDocuments(repositoryRoot) {
  const [cnb, buildImageSource] = await Promise.all([
    readFile(join(repositoryRoot, ".cnb.yml"), "utf8").then((source) => parse(source, { merge: true })),
    readFile(join(repositoryRoot, "Dockerfile.cnb"), "utf8"),
  ]);
  return { cnb, buildImageSource };
}

async function pathExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function verifyAutomation(repositoryRoot) {
  const { cnb, buildImageSource } = await loadAutomationDocuments(repositoryRoot);
  const errors = validateAutomationDocuments(cnb, { buildImageSource });
  const githubAutomation = [
    ".github/workflows/ci.yml",
    ".github/workflows/docs.yml",
    ".github/workflows/release.yml",
    ".github/dependabot.yml",
    ".release-please-manifest.json",
    "release-please-config.json",
  ];
  const legacyFiles = (
    await Promise.all(
      githubAutomation.map(async (path) => [path, await pathExists(join(repositoryRoot, path))]),
    )
  )
    .filter(([, exists]) => exists)
    .map(([path]) => path);
  requireCondition(
    errors,
    legacyFiles.length === 0,
    `仓库不得保留 GitHub 专属自动化：${legacyFiles.join(", ")}`,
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
    JSON.stringify(list(record(tasks["vscode:build"]).cmds)).includes("fafa-vscode..."),
    "VSIX 构建必须包含 workspace 依赖",
  );
  return errors;
}
