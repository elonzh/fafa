import { readFile } from "node:fs/promises";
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
  it("provides the complete CNB pull request and main build contract", async () => {
    await expect(verifyAutomation(repositoryRoot)).resolves.toEqual([]);
  });

  it("keeps the CNB build Dockerfile in the staged root context", async () => {
    await expect(readFile(resolve(repositoryRoot, "Dockerfile.cnb"), "utf8")).resolves.toContain(
      "FROM node:22-bookworm",
    );
  });

  it("lets CNB include the Dockerfile instead of filtering it as an extra context file", async () => {
    const { cnb } = await loadAutomationDocuments(repositoryRoot);
    expect(cnb.main.pull_request[0].docker.build).toEqual({ dockerfile: "Dockerfile.cnb" });
    expect(cnb.main.push[0].docker.build).toEqual({ dockerfile: "Dockerfile.cnb" });
  });

  it("rejects incomplete runners, unsafe integration and partial releases", () => {
    const errors = validateAutomationDocuments({
      main: {
        pull_request: [
          {
            name: "unsafe-pr",
            runner: { tags: "cnb:arch:arm64:v8" },
            docker: { image: "node:20" },
            imports: ["https://cnb.cool/elonzh/secrets/-/blob/main/wechat.yml"],
            stages: [{ name: "unsafe", script: "pnpm test:integration:wechat" }],
          },
        ],
        push: [],
      },
      $: {
        tag_push: [
          {
            stages: [{ name: "publish-partial-release", type: "git:release" }],
          },
        ],
      },
    });

    expect(errors).toEqual(
      expect.arrayContaining([
        "CNB PR 流水线必须使用 Linux amd64 runner",
        "CNB 流水线必须使用 Node.js 22 镜像",
        "CNB PR 流水线不得导入密钥或运行真实微信集成测试",
        "CNB main 推送必须运行完整质量门禁",
        "CNB main 推送必须构建并验证 Linux VSIX",
        "CNB main 推送必须上传 VSIX 与文档构建附件",
        "CNB tag 推送必须配置四个平台构建流水线与一个发布协调器",
        "CNB tag 推送必须在目标系统分别构建并验证四个平台 VSIX",
        "CNB 发布协调器必须等待四个平台并校验完整发行物",
        "CNB 发布协调器必须先创建草稿并在附件复核后公开 Release",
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
