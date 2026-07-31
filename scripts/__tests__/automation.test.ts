import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AUTOMATION_ACTION_VERSIONS,
  validateAutomationDocuments,
  verifyAutomation,
} from "../automation-contract.mjs";
import { expectedReleaseAssets, validateReleaseAssetNames } from "../release-assets.mjs";
import { validateReleaseRepository } from "../release-contract.mjs";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

describe("repository automation", () => {
  it("pins the current supported major versions for shared GitHub Actions", () => {
    expect(AUTOMATION_ACTION_VERSIONS).toEqual({
      checkout: "v7",
      configurePages: "v6",
      pnpmSetup: "v6",
      setupNode: "v7",
      uploadPagesArtifact: "v5",
    });
  });

  it("provides the complete CI, Pages and dependency-update contract", async () => {
    await expect(verifyAutomation(repositoryRoot)).resolves.toEqual([]);
  });

  it("rejects excessive permissions, incomplete runners and WeChat integration", () => {
    const errors = validateAutomationDocuments({
      ci: {
        on: { push: { branches: ["main"] }, pull_request: { branches: ["main"] }, workflow_dispatch: {} },
        permissions: { contents: "write" },
        concurrency: { "cancel-in-progress": false },
        jobs: {
          quality: { "runs-on": "ubuntu-latest", steps: [{ run: "pnpm test:integration:wechat" }] },
          "vscode-package": { strategy: { matrix: { os: ["ubuntu-24.04"] } }, steps: [] },
        },
      },
      docs: { on: {}, permissions: {}, jobs: { build: { steps: [] }, deploy: { steps: [] } } },
      dependabot: { updates: [] },
    });

    expect(errors).toEqual(
      expect.arrayContaining([
        "CI 默认权限必须只有 contents: read",
        "VSIX 矩阵缺少 macos-15-intel",
        "CI 不得读取微信凭据或运行真实微信测试",
        "文档 build 必须具有 contents: read 与 pages: write",
        "Pages deploy 必须具有 pages: write 与 id-token: write",
        "Dependabot 缺少 github-actions",
      ]),
    );
  });

  it("aligns versions and guards the complete draft-to-release flow", async () => {
    await expect(validateReleaseRepository(repositoryRoot)).resolves.toEqual([]);
  });

  it("rejects missing, duplicate and undeclared release assets", () => {
    const expected = expectedReleaseAssets("0.1.0");
    expect(expected).toHaveLength(4);
    expect(validateReleaseAssetNames(expected, "0.1.0")).toEqual([]);
    expect(validateReleaseAssetNames([...expected.slice(1), expected[1], "unexpected.txt"], "0.1.0")).toEqual(
      expect.arrayContaining([
        "缺少发行物：fafa-vscode-0.1.0-darwin-arm64.vsix",
        "发行物重名：fafa-vscode-0.1.0-darwin-x64.vsix",
        "存在未声明发行物：unexpected.txt",
      ]),
    );
  });
});
