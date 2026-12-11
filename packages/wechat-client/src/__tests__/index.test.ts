import { describe, expect, it, vi } from "vitest";
import { MemoryTokenStore, WechatApiError, WechatOfficialAccountClient } from "../index.js";

const credential = { appId: "wx-test", appSecret: "secret" };

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("WechatOfficialAccountClient", () => {
  it("probes the draft API and reuses the access token", async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("/cgi-bin/token")) return json({ access_token: "token", expires_in: 7200 });
      if (url.includes("/cgi-bin/draft/batchget")) return json({ total_count: 0, item_count: 0 });
      throw new Error(`Unexpected URL: ${url}`);
    });
    const client = new WechatOfficialAccountClient(new MemoryTokenStore(), fetcher);

    await expect(client.probeDraftCapability(credential)).resolves.toMatchObject({
      ok: true,
      draftApi: true,
    });
    await client.probeDraftCapability(credential);

    expect(fetcher.mock.calls.filter(([input]) => String(input).includes("/cgi-bin/token"))).toHaveLength(1);
  });

  it("creates, updates, and deletes a single-article draft", async () => {
    const requestBodies: unknown[] = [];
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.includes("/cgi-bin/token")) return json({ access_token: "token", expires_in: 7200 });
      if (init?.body && typeof init.body === "string") requestBodies.push(JSON.parse(init.body));
      if (url.includes("/cgi-bin/draft/add")) return json({ media_id: "draft-1" });
      if (url.includes("/cgi-bin/draft/update")) return json({ errcode: 0, errmsg: "ok" });
      if (url.includes("/cgi-bin/draft/delete")) return json({ errcode: 0, errmsg: "ok" });
      throw new Error(`Unexpected URL: ${url}`);
    });
    const client = new WechatOfficialAccountClient(new MemoryTokenStore(), fetcher);
    const article = {
      title: "Title",
      content: "<section></section>",
      thumbMediaId: "cover-1",
      needOpenComment: false,
      onlyFansCanComment: false,
    };

    await expect(client.createDraft(credential, article)).resolves.toBe("draft-1");
    await expect(client.updateDraft(credential, "draft-1", article)).resolves.toBeUndefined();
    await expect(client.deleteDraft(credential, "draft-1")).resolves.toBeUndefined();
    expect(requestBodies).toEqual([
      { articles: [{ ...articleToApi(article) }] },
      { media_id: "draft-1", index: 0, articles: articleToApi(article) },
      { media_id: "draft-1" },
    ]);
  });

  it("uploads article images without adding permanent material", async () => {
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.includes("/cgi-bin/token")) return json({ access_token: "token", expires_in: 7200 });
      if (url.includes("/cgi-bin/media/uploadimg")) {
        expect(init?.body).toBeInstanceOf(FormData);
        return json({ url: "http://mmbiz.qpic.cn/article-image-1", errcode: 0, errmsg: "ok" });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    const client = new WechatOfficialAccountClient(new MemoryTokenStore(), fetcher);

    await expect(
      client.uploadArticleImage(credential, {
        bytes: new Uint8Array([1, 2, 3]),
        filename: "article.png",
        mimeType: "image/png",
      }),
    ).resolves.toEqual({ url: "https://mmbiz.qpic.cn/article-image-1" });
    expect(fetcher.mock.calls.some(([input]) => String(input).includes("/material/add_material"))).toBe(
      false,
    );
  });

  it("uploads cover images as permanent WeChat material", async () => {
    const requestBodies: unknown[] = [];
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url.includes("/cgi-bin/token")) return json({ access_token: "token", expires_in: 7200 });
      if (url.includes("/cgi-bin/material/add_material")) {
        expect(url).toContain("type=image");
        expect(init?.body).toBeInstanceOf(FormData);
        return json({ media_id: "image-1", url: "http://mmbiz.qpic.cn/image-1" });
      }
      if (url.includes("/cgi-bin/material/del_material")) {
        if (init?.body && typeof init.body === "string") requestBodies.push(JSON.parse(init.body));
        return json({ errcode: 0, errmsg: "ok" });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    const client = new WechatOfficialAccountClient(new MemoryTokenStore(), fetcher);

    await expect(
      client.uploadPermanentImage(credential, {
        bytes: new Uint8Array([1, 2, 3]),
        filename: "image.png",
        mimeType: "image/png",
      }),
    ).resolves.toEqual({ mediaId: "image-1", url: "https://mmbiz.qpic.cn/image-1" });
    await expect(client.deletePermanentMaterial(credential, "image-1")).resolves.toBeUndefined();
    expect(requestBodies).toEqual([{ media_id: "image-1" }]);
  });

  it("exposes platform errors without product dependencies", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => json({ errcode: 40013, errmsg: "invalid appid" }));
    const client = new WechatOfficialAccountClient(new MemoryTokenStore(), fetcher);

    const failure = client.probeDraftCapability(credential);
    await expect(failure).rejects.toBeInstanceOf(WechatApiError);
    await expect(failure).rejects.toMatchObject({
      action: "access token",
      errcode: 40013,
      errmsg: "invalid appid",
    });
  });

  it("rejects non-object JSON payloads such as null with a structured WechatApiError", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => json(null));
    const client = new WechatOfficialAccountClient(new MemoryTokenStore(), fetcher);

    await expect(client.probeDraftCapability(credential)).rejects.toMatchObject({
      name: "WechatApiError",
      action: "access token",
    });
  });

  it("refreshes an invalidated cached token and retries the request once", async () => {
    let tokenCalls = 0;
    let probeCalls = 0;
    const store = new MemoryTokenStore();
    await store.set(credential.appId, {
      accessToken: "stale-token",
      expiresAt: Date.now() + 60 * 60 * 1000,
    });
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("/cgi-bin/token")) {
        tokenCalls += 1;
        return json({ access_token: "fresh-token", expires_in: 7200 });
      }
      if (url.includes("/cgi-bin/draft/batchget")) {
        probeCalls += 1;
        if (url.includes("access_token=stale-token")) {
          return json({ errcode: 40001, errmsg: "invalid credential" });
        }
        return json({ total_count: 0, item_count: 0 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    const client = new WechatOfficialAccountClient(store, fetcher);

    await expect(client.probeDraftCapability(credential)).resolves.toMatchObject({
      ok: true,
      draftApi: true,
    });
    expect(tokenCalls).toBe(1);
    expect(probeCalls).toBe(2);
    expect((await store.get(credential.appId))?.accessToken).toBe("fresh-token");
  });

  it("coalesces concurrent token refreshes for the same AppID", async () => {
    let tokenCalls = 0;
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("/cgi-bin/token")) {
        tokenCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 25));
        return json({ access_token: "shared-token", expires_in: 7200 });
      }
      if (url.includes("/cgi-bin/draft/batchget")) {
        return json({ total_count: 0, item_count: 0 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    const client = new WechatOfficialAccountClient(new MemoryTokenStore(), fetcher);

    await Promise.all([
      client.probeDraftCapability(credential),
      client.probeDraftCapability(credential),
      client.probeDraftCapability(credential),
    ]);
    expect(tokenCalls).toBe(1);
  });

  it("marks createDraft transport failures as uncertain without leaking secrets", async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("/cgi-bin/token")) return json({ access_token: "secret-tok", expires_in: 7200 });
      throw new Error("socket hang up access_token=secret-tok");
    });
    const client = new WechatOfficialAccountClient(new MemoryTokenStore(), fetcher);

    await expect(
      client.createDraft(credential, {
        title: "Title",
        content: "<section></section>",
        thumbMediaId: "cover-1",
        needOpenComment: false,
        onlyFansCanComment: false,
      }),
    ).rejects.toMatchObject({
      name: "WechatApiError",
      action: "draft create",
      uncertain: true,
      message: expect.not.stringContaining("secret-tok"),
    });
  });
});

function articleToApi(article: {
  title: string;
  content: string;
  thumbMediaId: string;
  needOpenComment: boolean;
  onlyFansCanComment: boolean;
}): Record<string, unknown> {
  return {
    title: article.title,
    content: article.content,
    thumb_media_id: article.thumbMediaId,
    need_open_comment: 0,
    only_fans_can_comment: 0,
  };
}
