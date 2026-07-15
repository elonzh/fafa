import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createProject,
  getFafaHome,
  loadProject,
  loadUserConfig,
  resolveInsideProject,
  resolveWechatCredential,
  saveUserConfig,
} from "./index";

describe("project configuration", () => {
  it("creates and reloads a project", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-config-"));
    const created = await createProject(root);
    const loaded = await loadProject(root);
    expect(loaded.config).toEqual(created.config);
    expect(await readFile(join(root, "fafa.config.yaml"), "utf8")).toContain("contentDir: content");
  });

  it("rejects paths outside the project", () => {
    expect(() => resolveInsideProject("/tmp/project", "../secret")).toThrow("escapes project root");
  });
});

describe("user configuration", () => {
  it("round trips without credentials", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-home-"));
    await saveUserConfig({ version: 1, accounts: [] }, home);
    expect(await loadUserConfig(home)).toEqual({ version: 1, accounts: [] });
  });

  it("honors an explicit fafa home", () => {
    expect(getFafaHome({ FAFA_HOME: "/tmp/fafa-explicit" })).toBe("/tmp/fafa-explicit");
  });

  it("loads an account from a restricted credential file", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-credentials-"));
    const path = join(home, "credentials.json");
    await writeFile(path, JSON.stringify({ main: { appId: "wx-test", appSecret: "secret" } }), {
      mode: 0o600,
    });

    await expect(
      resolveWechatCredential("main", { FAFA_WECHAT_CREDENTIALS_FILE: path }, home),
    ).resolves.toEqual({ appId: "wx-test", appSecret: "secret" });
  });
});
