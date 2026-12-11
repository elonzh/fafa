import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";

function record(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

function check(errors, condition, message) {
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

export function validateAutomationDocuments({ ci, docs, release }) {
  const errors = [];
  const ciText = JSON.stringify(record(ci));
  const docsText = JSON.stringify(record(docs));
  const releaseText = JSON.stringify(record(release));
  const allText = `${ciText}\n${docsText}\n${releaseText}`;

  const ciOn = record(record(ci).on);
  check(
    errors,
    list(record(ciOn.pull_request).branches).includes("main") &&
      list(record(ciOn.push).branches).includes("main"),
    "GitHub CI 必须检查 main 的 Pull Request 与推送",
  );
  check(
    errors,
    ciText.includes("pnpm check") && ciText.includes("task cli:verify"),
    "GitHub CI 必须运行 pnpm check 与 task cli:verify",
  );
  check(
    errors,
    !/WECHAT|APP_SECRET|VSCE_PAT|MARKETPLACE|NPM_TOKEN|NODE_AUTH_TOKEN|test:integration:wechat/i.test(ciText),
    "GitHub CI 不得引用敏感凭据或运行真实微信集成测试",
  );

  const docsJobs = record(record(docs).jobs);
  check(
    errors,
    docsText.includes("task docs:verify") &&
      docsText.includes("actions/deploy-pages") &&
      String(record(docsJobs.deploy).if ?? "").includes("pull_request"),
    "GitHub 文档工作流必须校验文档并仅对非 PR 运行部署 GitHub Pages",
  );

  const releaseOn = record(record(release).on);
  check(errors, list(record(releaseOn.push).tags).includes("v*"), "GitHub Release 工作流必须由 v* 标签触发");
  check(
    errors,
    releaseText.includes("task cli:verify") &&
      releaseText.includes('"id-token":"write"') &&
      releaseText.includes("npm publish") &&
      releaseText.includes("--provenance") &&
      releaseText.includes("gh release create"),
    "GitHub Release 必须校验打包、通过 OIDC 发布 npm 并创建 GitHub Release",
  );
  check(
    errors,
    !/WECHAT|APP_SECRET|NPM_TOKEN|NODE_AUTH_TOKEN|test:integration:wechat/i.test(releaseText),
    "GitHub Release 不得引用微信凭据、静态 npm Token 或运行真实微信集成测试",
  );
  check(
    errors,
    !/electron|desktop:verify|FaFa\.app|vscode:verify|orca:verify/i.test(allText),
    "GitHub 流水线不得构建已移除的桌面、VS Code 或 Orca 目标",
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
  const errors = validateAutomationDocuments(await loadAutomationDocuments(repositoryRoot));

  for (const legacy of [".cnb.yml", "Dockerfile.cnb"]) {
    check(errors, !(await pathExists(join(repositoryRoot, legacy))), `不得保留 CNB 配置：${legacy}`);
  }

  const rootManifest = JSON.parse(await readFile(join(repositoryRoot, "package.json"), "utf8"));
  const checkScript = String(record(rootManifest.scripts).check ?? "");
  check(
    errors,
    checkScript.includes("pnpm build") &&
      checkScript.indexOf("pnpm build") < checkScript.indexOf("pnpm test"),
    "pnpm check 必须在测试前构建 workspace 产物",
  );

  return errors;
}
