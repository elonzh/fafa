import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryTokenStore } from "@fafa/wechat-client";
import { describe, expect, it, vi } from "vitest";
import { FaFaWechatClient, JsonTokenStore } from "../src/index.js";

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("FaFa WeChat adapter", () => {
  it("persists access tokens in the internal home with restricted permissions", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-wechat-token-"));
    const store = new JsonTokenStore(home);
    const token = { accessToken: "token", expiresAt: 1234 };

    await store.set("wx-test", token);

    await expect(store.get("wx-test")).resolves.toEqual(token);
    await expect(readFile(join(home, "tokens.json"), "utf8")).resolves.toContain('"wx-test"');
    expect((await stat(join(home, "tokens.json"))).mode & 0o777).toBe(0o600);

    await store.remove("wx-test");
    await expect(store.get("wx-test")).resolves.toBeUndefined();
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
