import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateAutomationDocuments, verifyAutomation } from "./automation-contract.mjs";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

describe("repository automation", () => {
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
          "desktop-package": { "runs-on": "macos-latest", steps: [] },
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
        "Pages deploy 必须具有 pages: write 与 id-token: write",
        "Dependabot 缺少 github-actions",
      ]),
    );
  });
});
