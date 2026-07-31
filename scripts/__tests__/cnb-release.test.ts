import { describe, expect, it, vi } from "vitest";
import {
  CnbReleaseApi,
  expectedPublishedReleaseAssets,
  validateReleaseForPublication,
} from "../cnb-release-api.mjs";
import { validateReleaseEnvironment } from "../release-environment.mjs";

describe("release environment", () => {
  it("accepts an exact version tag and matching native runner", () => {
    expect(
      validateReleaseEnvironment({
        tag: "v0.1.0",
        version: "0.1.0",
        expectedTarget: "darwin-arm64",
        platform: "darwin",
        arch: "arm64",
        nodeVersion: "v22.19.0",
        pnpmVersion: "11.1.0",
      }),
    ).toEqual([]);
  });

  it("rejects a mismatched tag, platform and toolchain", () => {
    expect(
      validateReleaseEnvironment({
        tag: "v0.2.0",
        version: "0.1.0",
        expectedTarget: "win32-x64",
        platform: "linux",
        arch: "x64",
        nodeVersion: "v20.19.0",
        pnpmVersion: "10.9.0",
      }),
    ).toEqual([
      "发行标签必须严格等于 v0.1.0，实际为 v0.2.0",
      "发行 runner 必须匹配 win32-x64，实际为 linux-x64",
      "发行 runner 必须使用 Node.js 22，实际为 v20.19.0",
      "发行 runner 必须使用 pnpm 11，实际为 10.9.0",
    ]);
  });
});

describe("CNB release API", () => {
  it("requires a draft on the tagged commit with exactly five published assets", () => {
    const expected = expectedPublishedReleaseAssets("0.1.0");
    expect(expected).toEqual([
      "fafa-vscode-0.1.0-darwin-arm64.vsix",
      "fafa-vscode-0.1.0-darwin-x64.vsix",
      "fafa-vscode-0.1.0-linux-x64.vsix",
      "fafa-vscode-0.1.0-win32-x64.vsix",
      "SHA256SUMS",
    ]);
    expect(
      validateReleaseForPublication(
        {
          draft: true,
          tag_name: "v0.1.0",
          tag_commitish: "abc123",
          assets: expected.map((name) => ({ name, size: 10 })),
        },
        { tag: "v0.1.0", commit: "abc123", version: "0.1.0" },
      ),
    ).toEqual([]);
  });

  it("rejects public, mismatched and incomplete releases", () => {
    expect(
      validateReleaseForPublication(
        {
          draft: false,
          tag_name: "v0.1.0",
          tag_commitish: "wrong",
          assets: [{ name: "SHA256SUMS", size: 0 }],
        },
        { tag: "v0.1.0", commit: "abc123", version: "0.1.0" },
      ),
    ).toEqual(
      expect.arrayContaining([
        "CNB Release 必须保持草稿直到附件验证完成",
        "CNB Release 的目标提交与标签提交不一致",
        "CNB Release 附件为空：SHA256SUMS",
        "缺少发行物：fafa-vscode-0.1.0-linux-x64.vsix",
      ]),
    );
  });

  it("uploads through HTTPS and confirms only against the configured CNB API origin", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("[]", { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            upload_url: "https://objects.example.test/upload",
            verify_url:
              "https://api.cnb.cool/elonzh/fafa/-/git/commit-assets/abc/asset-upload-confirmation/token/path",
          }),
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    const api = new CnbReleaseApi({
      endpoint: "https://api.cnb.cool",
      repo: "elonzh/fafa",
      token: "secret",
      fetchImpl: fetchMock,
    });

    await api.uploadCommitAsset({
      commit: "abc",
      name: "artifact.vsix",
      bytes: Buffer.from("artifact"),
    });

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[2]?.[0]).toBe("https://objects.example.test/upload");
    expect(fetchMock.mock.calls[3]?.[0]).toContain("https://api.cnb.cool/");
  });

  it("refuses a cross-origin upload confirmation URL", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("[]", { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            upload_url: "https://objects.example.test/upload",
            verify_url: "https://attacker.example/confirm",
          }),
          { status: 201 },
        ),
      );
    const api = new CnbReleaseApi({
      endpoint: "https://api.cnb.cool",
      repo: "elonzh/fafa",
      token: "secret",
      fetchImpl: fetchMock,
    });

    await expect(
      api.uploadCommitAsset({
        commit: "abc",
        name: "artifact.vsix",
        bytes: Buffer.from("artifact"),
      }),
    ).rejects.toThrow("CNB 上传确认地址必须与 API 地址同源");
  });
});
