import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProject } from "@fafa/config";
import type { WechatDraftClient } from "@fafa/wechat-client";
import { afterEach, describe, expect, it } from "vitest";
import {
  CSRF_HEADER_NAME,
  CSRF_HEADER_VALUE,
  type RunningWebWorkbenchServer,
  readDaemonState,
  startWebWorkbenchServer,
} from "../index";

const ONE_PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const activeServers: RunningWebWorkbenchServer[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const server = activeServers.pop();
    if (server) await server.close();
  }
});

async function createSampleLibrary(prefix: string, title: string, body = "测试正文内容。"): Promise<string> {
  const root = await realpath(await mkdtemp(join(tmpdir(), prefix)));
  await createProject(root);
  await mkdir(join(root, "assets"), { recursive: true });
  await writeFile(join(root, "assets", "cover.png"), ONE_PIXEL_PNG);
  await writeFile(
    join(root, "hello.md"),
    `---\nid: hello\ntitle: ${title}\ncover: ./assets/cover.png\n---\n\n# ${title}\n\n${body}\n`,
    "utf8",
  );
  return root;
}

function createFakeWechatClient(): WechatDraftClient {
  let seq = 0;
  return {
    async probeDraftCapability() {
      return { ok: true, draftApi: true, checkedAt: "2026-12-06T00:00:00.000Z" };
    },
    async uploadArticleImage() {
      seq += 1;
      return { url: `https://mmbiz.qpic.cn/inline-${seq}.png` };
    },
    async uploadPermanentImage() {
      seq += 1;
      return { mediaId: `thumb_${seq}`, url: `https://mmbiz.qpic.cn/thumb-${seq}.png` };
    },
    async createDraft() {
      return "draft_media_1";
    },
    async updateDraft() {},
  };
}

async function rawRequestWithCustomHost(
  port: number,
  path: string,
  hostHeader: string,
): Promise<{ status: number; body: string }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port,
        path,
        method: "GET",
        headers: { Host: hostHeader },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          resolvePromise({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("error", rejectPromise);
    req.end();
  });
}

describe("web workbench server", () => {
  it("refuses binding to non-loopback host", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-web-home-"));
    await expect(
      startWebWorkbenchServer({
        home,
        host: "0.0.0.0",
        port: 0,
      }),
    ).rejects.toThrow("loopback");
  });

  it("enforces loopback host allowlist, same-site checks, and CSRF protection without local unlock friction", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-web-home-"));
    const server = await startWebWorkbenchServer({
      home,
      port: 0,
      writeDaemonState: true,
    });
    activeServers.push(server);

    const daemon = await readDaemonState(home);
    expect(daemon).toMatchObject({ host: "127.0.0.1", port: server.port, pid: process.pid });

    // Public health endpoint succeeds
    const healthRes = await fetch(`${server.url}/api/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as { ok: boolean; data: { port: number } };
    expect(healthJson.ok).toBe(true);
    expect(healthJson.data.port).toBe(server.port);

    // DNS Rebinding Host check rejects untrusted Host
    const badHost = await rawRequestWithCustomHost(server.port, "/api/health", "evil.example.com");
    expect(badHost.status).toBe(403);

    // Local direct API access works without an unlock/cookie barrier
    const bootstrapRes = await fetch(`${server.url}/api/bootstrap`);
    expect(bootstrapRes.status).toBe(200);

    // Cross-site GET API access is rejected
    const crossSiteRead = await fetch(`${server.url}/api/bootstrap`, {
      headers: { "sec-fetch-site": "cross-site" },
    });
    expect(crossSiteRead.status).toBe(403);

    // Foreign Origin GET API access is rejected
    const foreignOriginRead = await fetch(`${server.url}/api/bootstrap`, {
      headers: { origin: "https://evil.example" },
    });
    expect(foreignOriginRead.status).toBe(403);

    // Write request without CSRF header is rejected
    const noCsrf = await fetch(`${server.url}/api/libraries`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ root: home }),
    });
    expect(noCsrf.status).toBe(403);

    // Write request with foreign Origin is rejected
    const foreignOrigin = await fetch(`${server.url}/api/libraries`, {
      method: "POST",
      headers: {
        origin: "https://evil.example",
        [CSRF_HEADER_NAME]: CSRF_HEADER_VALUE,
        "content-type": "application/json",
      },
      body: JSON.stringify({ root: home }),
    });
    expect(foreignOrigin.status).toBe(403);

    await server.close();
    activeServers.pop();
    expect(await readDaemonState(home)).toBeNull();
  });

  it("isolates multiple libraries, caches previews, updates article overrides, and enforces draft confirmation", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-web-home-"));
    const libA = await createSampleLibrary("fafa-web-lib-a-", "项目甲文章");
    const libB = await createSampleLibrary("fafa-web-lib-b-", "项目乙文章");
    const server = await startWebWorkbenchServer({
      home,
      port: 0,
      dependencies: {
        createWechatClient: () => createFakeWechatClient(),
        inspectBrowser: async () => ({ status: "missing", source: "missing" }),
        installBrowser: async () => ({
          status: "ready",
          source: "managed",
          executablePath: "/fake/chromium",
        }),
      },
    });
    activeServers.push(server);
    const writeHeaders = {
      "content-type": "application/json",
      [CSRF_HEADER_NAME]: CSRF_HEADER_VALUE,
    };

    // Browse local directories
    const browseRes = await fetch(`${server.url}/api/fs/browse?path=${encodeURIComponent(libA)}`);
    expect(browseRes.status).toBe(200);
    const browseJson = (await browseRes.json()) as { ok: boolean; data: { hasConfig: boolean } };
    expect(browseJson.data.hasConfig).toBe(true);

    // Register A and B
    const regA = (await (
      await fetch(`${server.url}/api/libraries`, {
        method: "POST",
        headers: writeHeaders,
        body: JSON.stringify({ root: libA, name: "库A" }),
      })
    ).json()) as { ok: boolean; data: { library: { id: string } } };
    const regB = (await (
      await fetch(`${server.url}/api/libraries`, {
        method: "POST",
        headers: writeHeaders,
        body: JSON.stringify({ root: libB, name: "库B" }),
      })
    ).json()) as { ok: boolean; data: { library: { id: string } } };

    const idA = regA.data.library.id;
    const idB = regB.data.library.id;
    expect(idA).not.toBe(idB);

    // Strict isolation: A only sees A's articles, B only sees B's articles
    const snapA = (await (await fetch(`${server.url}/api/libraries/${idA}/articles`)).json()) as {
      data: { articles: { name: string; path: string }[] };
    };
    const snapB = (await (await fetch(`${server.url}/api/libraries/${idB}/articles`)).json()) as {
      data: { articles: { name: string; path: string }[] };
    };
    expect(snapA.data.articles.map((a) => a.name)).toEqual(["项目甲文章"]);
    expect(snapB.data.articles.map((a) => a.name)).toEqual(["项目乙文章"]);

    // Preview build + warm cache hit
    const preview1 = (await (
      await fetch(`${server.url}/api/libraries/${idA}/preview?path=hello.md`)
    ).json()) as {
      data: {
        cached: boolean;
        title: string;
        previewHtml: string;
        wechatHtml: string;
        overrides: Record<string, string>;
      };
    };
    expect(preview1.data.cached).toBe(false);
    expect(preview1.data.title).toBe("项目甲文章");
    expect(preview1.data.previewHtml).toContain("项目甲文章");
    expect(preview1.data.wechatHtml.length).toBeGreaterThan(0);
    expect(preview1.data.overrides).toEqual({});

    const preview2 = (await (
      await fetch(`${server.url}/api/libraries/${idA}/preview?path=hello.md`)
    ).json()) as { data: { cached: boolean } };
    expect(preview2.data.cached).toBe(true);

    // Update article theme override and verify front matter + accurate overrides echo
    const themed = (await (
      await fetch(`${server.url}/api/libraries/${idA}/article-options`, {
        method: "PATCH",
        headers: writeHeaders,
        body: JSON.stringify({ articlePath: "hello.md", field: "theme", value: "green" }),
      })
    ).json()) as { data: { theme: { reference: string }; overrides: { theme?: string } } };
    expect(themed.data.theme.reference).toBe("green");
    expect(themed.data.overrides.theme).toBe("green");
    expect(await readFile(join(libA, "hello.md"), "utf8")).toContain('theme: "green"');

    // Clear override back to project default
    const cleared = (await (
      await fetch(`${server.url}/api/libraries/${idA}/article-options`, {
        method: "PATCH",
        headers: writeHeaders,
        body: JSON.stringify({ articlePath: "hello.md", field: "theme", value: null }),
      })
    ).json()) as { data: { theme: { reference: string }; overrides: { theme?: string } } };
    expect(cleared.data.theme.reference).toBe("default");
    expect(cleared.data.overrides.theme).toBeUndefined();

    // Accounts API never returns appSecret
    const accRes = (await (
      await fetch(`${server.url}/api/accounts`, {
        method: "POST",
        headers: writeHeaders,
        body: JSON.stringify({
          id: "main",
          name: "测试号",
          appId: "wx-test-1",
          appSecret: "super-secret-value",
          test: true,
        }),
      })
    ).json()) as { data: { items: Record<string, unknown>[] } };
    expect(accRes.data.items).toHaveLength(1);
    expect(accRes.data.items[0]).not.toHaveProperty("appSecret");
    expect(JSON.stringify(accRes)).not.toContain("super-secret-value");

    // Draft preflight + confirmation + stale hash guard
    const planRes = (await (
      await fetch(`${server.url}/api/libraries/${idA}/draft/plan`, {
        method: "POST",
        headers: writeHeaders,
        body: JSON.stringify({ articlePath: "hello.md", accountId: "main" }),
      })
    ).json()) as { data: { buildHash: string; action: string } };
    expect(planRes.data.action).toBe("create");

    // Missing confirmation rejected
    const unconfirmed = await fetch(`${server.url}/api/libraries/${idA}/draft/push`, {
      method: "POST",
      headers: writeHeaders,
      body: JSON.stringify({
        articlePath: "hello.md",
        accountId: "main",
        expectedBuildHash: planRes.data.buildHash,
        confirmed: false,
      }),
    });
    expect(unconfirmed.status).toBe(400);

    // Stale hash rejected with 409
    const stale = await fetch(`${server.url}/api/libraries/${idA}/draft/push`, {
      method: "POST",
      headers: writeHeaders,
      body: JSON.stringify({
        articlePath: "hello.md",
        accountId: "main",
        expectedBuildHash: "wrong-hash",
        confirmed: true,
      }),
    });
    expect(stale.status).toBe(409);

    // Confirmed push with matching hash succeeds
    const pushed = (await (
      await fetch(`${server.url}/api/libraries/${idA}/draft/push`, {
        method: "POST",
        headers: writeHeaders,
        body: JSON.stringify({
          articlePath: "hello.md",
          accountId: "main",
          expectedBuildHash: planRes.data.buildHash,
          confirmed: true,
        }),
      })
    ).json()) as { ok: boolean; data: { mediaId: string; action: string } };
    expect(pushed.ok).toBe(true);
    expect(pushed.data.mediaId).toBe("draft_media_1");
    expect(pushed.data.action).toBe("created");

    // Browser status / install recovery endpoints
    const bStatus = (await (await fetch(`${server.url}/api/browser/status`)).json()) as {
      data: { available: boolean };
    };
    expect(bStatus.data.available).toBe(false);

    const bInstall = (await (
      await fetch(`${server.url}/api/browser/install`, { method: "POST", headers: writeHeaders })
    ).json()) as { data: { status: string; browser: { available: boolean } } };
    expect(bInstall.data.status).toBe("installed");
    expect(bInstall.data.browser.available).toBe(true);
  });

  it("streams live SSE article.updated events when external editors save markdown files", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-web-watch-home-"));
    const libRoot = await createSampleLibrary("fafa-web-watch-lib-", "实时监听测试", "初始内容");
    const server = await startWebWorkbenchServer({ home, port: 0 });
    activeServers.push(server);
    const writeHeaders = {
      "content-type": "application/json",
      [CSRF_HEADER_NAME]: CSRF_HEADER_VALUE,
    };

    const reg = (await (
      await fetch(`${server.url}/api/libraries`, {
        method: "POST",
        headers: writeHeaders,
        body: JSON.stringify({ root: libRoot }),
      })
    ).json()) as { data: { library: { id: string } } };
    const libId = reg.data.library.id;

    // Prime preview cache
    const before = (await (
      await fetch(`${server.url}/api/libraries/${libId}/preview?path=hello.md`)
    ).json()) as { data: { previewHtml: string } };
    expect(before.data.previewHtml).toContain("初始内容");

    // Open SSE stream
    const controller = new AbortController();
    const sseRes = await fetch(`${server.url}/api/events?libraryId=${encodeURIComponent(libId)}`, {
      signal: controller.signal,
    });
    expect(sseRes.status).toBe(200);
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    const receivedEvents: { type: string; paths?: string[] }[] = [];
    const queuedEvents: { type: string; paths?: string[] }[] = [];
    let buffer = "";

    const readNextEvent = async (): Promise<{ type: string; paths?: string[] }> => {
      if (queuedEvents.length > 0) return queuedEvents.shift()!;
      while (true) {
        const { value, done } = await reader.read();
        if (done) throw new Error("SSE stream closed unexpectedly");
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";
        for (const chunk of parts) {
          const dataLine = chunk.split("\n").find((line) => line.startsWith("data: "));
          if (dataLine) {
            queuedEvents.push(
              JSON.parse(dataLine.slice("data: ".length)) as { type: string; paths?: string[] },
            );
          }
        }
        if (queuedEvents.length > 0) return queuedEvents.shift()!;
      }
    };

    const first = await readNextEvent();
    expect(first.type).toBe("connected");

    // Simulate external editor (e.g. Orca editor) saving the markdown file
    await new Promise((r) => setTimeout(r, 120));
    await writeFile(
      join(libRoot, "hello.md"),
      "---\nid: hello\ntitle: 实时监听测试\ncover: ./assets/cover.png\n---\n\n# 实时监听测试\n\n外部编辑器更新后的正文！\n",
      "utf8",
    );

    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const next = await readNextEvent();
      receivedEvents.push(next);
      if (next.type === "article.updated") break;
    }
    controller.abort();

    expect(receivedEvents.some((ev) => ev.type === "article.updated")).toBe(true);

    const after = (await (
      await fetch(`${server.url}/api/libraries/${libId}/preview?path=hello.md`)
    ).json()) as { data: { previewHtml: string; cached: boolean } };
    expect(after.data.cached).toBe(false);
    expect(after.data.previewHtml).toContain("外部编辑器更新后的正文！");
  });

  it("rejects invalid export formats, enforces Origin/Host pairing, and prevents child libraries from falling back to parent projects", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-web-strict-home-"));
    const parentRoot = await createSampleLibrary("fafa-web-parent-", "父项目文章", "父正文");
    const childRoot = join(parentRoot, "child-lib");
    await mkdir(join(childRoot, "assets"), { recursive: true });
    await writeFile(join(childRoot, "fafa.config.yaml"), "version: 1\n", "utf8");
    await writeFile(join(childRoot, "assets", "cover.png"), ONE_PIXEL_PNG);
    await writeFile(
      join(childRoot, "child.md"),
      "---\nid: child\ntitle: 子项目文章\ncover: ./assets/cover.png\n---\n# 子项目\n",
      "utf8",
    );

    const server = await startWebWorkbenchServer({ home, port: 0 });
    activeServers.push(server);
    const writeHeaders = {
      "content-type": "application/json",
      [CSRF_HEADER_NAME]: CSRF_HEADER_VALUE,
    };

    // Origin/Host mismatch must be rejected (Origin localhost vs Host 127.0.0.1)
    const mismatchedOrigin = await fetch(`${server.url}/api/bootstrap`, {
      headers: { Origin: `http://localhost:${server.port}` },
    });
    expect(mismatchedOrigin.status).toBe(403);

    const reg = (await (
      await fetch(`${server.url}/api/libraries`, {
        method: "POST",
        headers: writeHeaders,
        body: JSON.stringify({ root: childRoot }),
      })
    ).json()) as { data: { library: { id: string } } };
    const childId = reg.data.library.id;

    // Invalid export format must fail with 400 instead of silently falling back to HTML
    const badExport = await fetch(`${server.url}/api/libraries/${childId}/export`, {
      method: "POST",
      headers: writeHeaders,
      body: JSON.stringify({ articlePath: "child.md", format: "docx", appearance: "day" }),
    });
    expect(badExport.status).toBe(400);

    // Removing child's fafa.config.yaml must NOT silently fall back to parentRoot!
    await rm(join(childRoot, "fafa.config.yaml"));
    await fetch(`${server.url}/api/libraries/${childId}/refresh`, {
      method: "POST",
      headers: writeHeaders,
    });
    const missingConfigSnapshot = await fetch(`${server.url}/api/libraries/${childId}/articles`);
    expect(missingConfigSnapshot.status).toBe(404);
  });
});
