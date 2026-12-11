import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  loadAutomationDocuments,
  validateAutomationDocuments,
  verifyAutomation,
} from "../automation-contract.mjs";
import { validateReleaseRepository } from "../release-contract.mjs";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

describe("repository automation", () => {
  it("satisfies the CI, docs, and release invariants", async () => {
    await expect(verifyAutomation(repositoryRoot)).resolves.toEqual([]);
    await expect(validateReleaseRepository(repositoryRoot)).resolves.toEqual([]);
  });

  it("loads valid GitHub Actions workflows for CI, docs, and release", async () => {
    const { ci, docs, release } = await loadAutomationDocuments(repositoryRoot);
    expect(ci.name).toBe("CI");
    expect(docs.name).toBe("Documentation");
    expect(release.name).toBe("Release");
  });

  it("rejects unsafe credentials, live integration tests, and unguarded releases", () => {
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
      release: { on: {}, jobs: { release: { steps: [{ run: "NPM_TOKEN=secret" }] } } },
    });

    expect(errors).toEqual(
      expect.arrayContaining([
        "GitHub CI 必须检查 main 的 Pull Request 与推送",
        "GitHub CI 必须运行 pnpm check 与 task cli:verify",
        "GitHub CI 不得引用敏感凭据或运行真实微信集成测试",
        "GitHub 文档工作流必须校验文档并仅对非 PR 运行部署 GitHub Pages",
        "GitHub Release 工作流必须由 v* 标签触发",
        "GitHub Release 必须校验打包、通过 OIDC 发布 npm 并创建 GitHub Release",
        "GitHub Release 不得引用微信凭据、静态 npm Token 或运行真实微信集成测试",
      ]),
    );
  });
});
