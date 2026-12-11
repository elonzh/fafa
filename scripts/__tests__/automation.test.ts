import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  loadAutomationDocuments,
  validateAutomationDocuments,
  verifyAutomation,
} from "../automation-contract.mjs";
import { expectedReleaseAssets, validateReleaseAssetNames } from "../release-assets.mjs";
import { validateReleaseRepository } from "../release-contract.mjs";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

describe("repository automation", () => {
  it("provides the complete GitHub Actions CI, docs, and release contract", async () => {
    await expect(verifyAutomation(repositoryRoot)).resolves.toEqual([]);
  });

  it("loads valid GitHub Actions workflows for CI, docs, and release", async () => {
    const { ci, docs, release } = await loadAutomationDocuments(repositoryRoot);
    expect(ci.name).toBe("CI");
    expect(docs.name).toBe("Documentation");
    expect(release.name).toBe("Release");
  });

  it("rejects incomplete matrices, unsafe integration tests, and unguarded releases", () => {
    const errors = validateAutomationDocuments({
      ci: {
        on: {},
        jobs: {
          quality: {
            steps: [{ run: "pnpm test:integration:wechat" }],
          },
        },
      },
      docs: { jobs: {} },
      release: { on: {}, jobs: {} },
    });

    expect(errors).toEqual(
      expect.arrayContaining([
        "GitHub CI 必须检查指向 main 的 Pull Request",
        "GitHub CI 必须检查 main 推送",
        "GitHub CI 必须使用单一 ubuntu-24.04 quality 作业",
        "GitHub CI 必须固定 Node.js 22 与 pnpm 11",
        "GitHub CI 质量门禁必须按顺序安装冻结锁文件、运行完整 pnpm check 并执行 task cli:verify",
        "GitHub CI 不得读取微信/Marketplace/npm 凭据或运行真实微信集成测试",
        "GitHub 文档工作流必须将 PR 构建与 github-pages 生产并发组隔离",
        "GitHub 文档构建作业必须使用只读权限和 FAFA_DOCS_BASE=/fafa/ 并运行 task docs:verify",
        "GitHub 文档工作流必须仅对非 PR 的 main 运行上传并部署到 GitHub Pages",
        "GitHub Release 工作流必须由 v* 标签触发",
        "GitHub Release 质量门禁作业必须仅持有只读权限、禁用持久化凭据并运行 pnpm check",
        "GitHub Release CLI 构建作业必须在只读权限下按不可变提交 SHA 校验 npm 包并生成 SHA256SUMS",
        "GitHub Release 必须先创建草稿、校验附件与 SHA256SUMS 并在上传后按顺序公开",
        "GitHub Release 必须在公开后通过 OIDC Trusted Publishing 发布 CLI npm 包，并支持从已公开 Release 校验恢复",
      ]),
    );
  });

  it("detects semantic mutations in CI, docs, and release workflows", async () => {
    const baseline = await loadAutomationDocuments(repositoryRoot);

    const echoCheck = structuredClone(baseline);
    const checkStep = echoCheck.ci.jobs.quality.steps.find((s: { run?: string }) => s.run === "pnpm check");
    checkStep.run = "echo pnpm check";
    expect(validateAutomationDocuments(echoCheck).length).toBeGreaterThan(0);

    const extraCiJob = structuredClone(baseline);
    extraCiJob.ci.on.push.branches = ["develop"];
    extraCiJob.ci.jobs.extra = { "runs-on": "ubuntu-24.04", steps: [] };
    expect(validateAutomationDocuments(extraCiJob).length).toBeGreaterThan(0);

    const brokenDocs = structuredClone(baseline);
    brokenDocs.docs.jobs.build.env.FAFA_DOCS_BASE = "/";
    brokenDocs.docs.jobs.deploy.if = "false";
    expect(validateAutomationDocuments(brokenDocs).length).toBeGreaterThan(0);

    const brokenNpmOrder = structuredClone(baseline);
    brokenNpmOrder.release.jobs["publish-npm"].needs = ["validate"];
    expect(validateAutomationDocuments(brokenNpmOrder).length).toBeGreaterThan(0);

    const reversedReleaseSteps = structuredClone(baseline);
    const publishStep = reversedReleaseSteps.release.jobs["publish-release"].steps.find(
      (s: { run?: string }) => typeof s.run === "string" && s.run.includes("gh release edit"),
    );
    publishStep.run = "gh release edit --draft=false\ngh release upload\ngh release create --draft";
    expect(validateAutomationDocuments(reversedReleaseSteps).length).toBeGreaterThan(0);
  });

  it("aligns versions and guards the complete draft-to-release flow", async () => {
    await expect(validateReleaseRepository(repositoryRoot)).resolves.toEqual([]);
  });

  it("rejects missing, duplicate and undeclared release assets", () => {
    const expected = expectedReleaseAssets("0.1.0");
    expect(expected).toEqual(["elonzh-fafa-0.1.0.tgz"]);
    expect(validateReleaseAssetNames(expected, "0.1.0")).toEqual([]);
    expect(
      validateReleaseAssetNames(
        ["elonzh-fafa-0.1.0.tgz", "elonzh-fafa-0.1.0.tgz", "unexpected.txt"],
        "0.1.0",
      ),
    ).toEqual(
      expect.arrayContaining(["发行物重名：elonzh-fafa-0.1.0.tgz", "存在未声明发行物：unexpected.txt"]),
    );
    expect(validateReleaseAssetNames([], "0.1.0")).toEqual(["缺少发行物：elonzh-fafa-0.1.0.tgz"]);
  });
});
