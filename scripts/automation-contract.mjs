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
  return build.dockerfile === ".cnb/Dockerfile" && /^FROM\s+node:22(?:\b|[-.])/m.test(buildImageSource);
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

  const automationText = JSON.stringify(cnb);
  const fallback = record(record(cnb).$);
  requireCondition(
    errors,
    !("tag_push" in fallback) && !automationText.includes('"type":"git:release"'),
    "接入四平台自托管 runner 前不得配置 tag_push 或 git:release",
  );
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
    readFile(join(repositoryRoot, ".cnb/Dockerfile"), "utf8"),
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
