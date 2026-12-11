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
        "GitHub CI 必须检查 Pull Request",
        "GitHub CI 必须检查 main 推送",
        "GitHub CI 质量门禁必须安装冻结锁文件并运行完整 pnpm check",
        "GitHub CI 必须固定 Node.js 22 与 pnpm 11",
        "GitHub CI 不得读取微信/Marketplace/npm 凭据或运行真实微信集成测试",
        "GitHub CI 必须在 ubuntu-24.04 上运行 task cli:verify 验证 npm CLI 压缩包",
        "GitHub 文档工作流必须校验文档并部署到 GitHub Pages",
        "GitHub Release 工作流必须由 v* 标签触发",
        "GitHub Release 必须先创建草稿、校验发行附件与 SHA256SUMS 并在上传后公开",
        "GitHub Release 必须验证 CLI npm 包并通过 OIDC Trusted Publishing 发布",
      ]),
    );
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
