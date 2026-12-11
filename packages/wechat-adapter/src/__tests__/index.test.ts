import { mkdtemp, readdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryTokenStore } from "@fafa/wechat-client";
import { describe, expect, it, vi } from "vitest";
import { FaFaWechatClient, JsonTokenStore } from "../index.js";

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("FaFa WeChat adapter", () => {
  it("persists per-account access tokens with restricted permissions and handles concurrent writes", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-wechat-token-"));
    const store = new JsonTokenStore(home);
    const tokenA = { accessToken: "token-a", expiresAt: 1234 };
    const tokenB = { accessToken: "token-b", expiresAt: 5678 };

    await Promise.all([store.set("wx-test-a", tokenA), store.set("wx-test-b", tokenB)]);

    await expect(store.get("wx-test-a")).resolves.toEqual(tokenA);
    await expect(store.get("wx-test-b")).resolves.toEqual(tokenB);

    const tokenFiles = await readdir(join(home, "tokens"));
    expect(tokenFiles).toHaveLength(2);
    for (const file of tokenFiles) {
      expect((await stat(join(home, "tokens", file))).mode & 0o777).toBe(0o600);
    }

    await store.remove("wx-test-a");
    await expect(store.get("wx-test-a")).resolves.toBeUndefined();
    await expect(store.get("wx-test-b")).resolves.toEqual(tokenB);
  });

  it("self-heals corrupted token cache files without blocking WeChat operations", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-wechat-token-corrupt-"));
    const store = new JsonTokenStore(home);
    await store.set("wx-corrupt", { accessToken: "ok", expiresAt: 9999 });
    const [file] = await readdir(join(home, "tokens"));
    await writeFile(join(home, "tokens", file as string), "{invalid json", "utf8");

    await expect(store.get("wx-corrupt")).resolves.toBeUndefined();
    await store.set("wx-corrupt", { accessToken: "recovered", expiresAt: 12345 });
    await expect(store.get("wx-corrupt")).resolves.toEqual({ accessToken: "recovered", expiresAt: 12345 });
  });

  it("maps client errors to a stable product error", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => json({ errcode: 40013, errmsg: "invalid appid" }));
    const client = new FaFaWechatClient(new MemoryTokenStore(), fetcher);

    await expect(
      client.probeDraftCapability({ appId: "wx-test", appSecret: "secret" }),
    ).rejects.toMatchObject({
      code: "WECHAT_API_ERROR",
      details: {
        action: "access token",
        errcode: 40013,
        errmsg: "invalid appid",
      },
    });
  });
});
