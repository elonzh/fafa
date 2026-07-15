import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProject } from "@fafa/config";
import type { WechatCapabilityProbe, WechatDraftClient, WechatUploadResult } from "@fafa/wechat-adapter";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FafaDatabase, FafaService } from "./index.js";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lPccvwAAAABJRU5ErkJggg==",
  "base64",
);

class FakeWechatClient implements WechatDraftClient {
  readonly uploadImage = vi.fn(
    async (): Promise<WechatUploadResult> => ({
      mediaId: `asset-${this.uploadImage.mock.calls.length}`,
      url: `https://mmbiz.qpic.cn/asset-${this.uploadImage.mock.calls.length}`,
    }),
  );
  readonly createDraft = vi.fn(async (): Promise<string> => "draft-1");
  readonly updateDraft = vi.fn(async (): Promise<void> => undefined);
  readonly probe = vi.fn(
    async (): Promise<WechatCapabilityProbe> => ({
      ok: true,
      draftApi: true,
      checkedAt: new Date().toISOString(),
    }),
  );
}

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

async function fixture(): Promise<{ root: string; articleDir: string }> {
  const root = await mkdtemp(join(tmpdir(), "fafa-application-"));
  temporaryDirectories.push(root);
  await createProject(root);
  const articleDir = join(root, "content", "hello");
  await writeFile(join(root, "content", ".keep"), "");
  await mkdir(articleDir, { recursive: true });
  await writeFile(join(articleDir, "cover.png"), TINY_PNG);
  await writeFile(
    join(articleDir, "index.md"),
    "---\nid: hello\nname: Hello\n---\n# Hello\n\n![cover](./cover.png)\n",
  );
  await writeFile(
    join(articleDir, "platform.wechat.main.yaml"),
    "platform: wechat\naccount: main\ntitle: Hello WeChat\ncomments:\n  open: false\n  fansOnly: false\n",
  );
  return { root, articleDir };
}

describe("FafaService", () => {
  it("builds a self-contained preview and plans an initial draft", async () => {
    const { root } = await fixture();
    const wechat = new FakeWechatClient();
    const service = await FafaService.open(root, { wechat, home: join(root, ".home") });

    const build = await service.build("content/hello", "main");
    const plan = await service.planDraftPush("content/hello", "main");

    expect(build.previewHtml).toContain("data:image/png;base64,");
    expect(plan).toMatchObject({ articleId: "hello", accountId: "main", action: "create", uploads: 2 });
    service.close();
  });

  it("creates once, updates thereafter, and reuses uploaded assets", async () => {
    const { root } = await fixture();
    const wechat = new FakeWechatClient();
    const service = await FafaService.open(root, {
      wechat,
      home: join(root, ".home"),
      environment: {
        FAFA_WECHAT_APP_ID: "wx-test",
        FAFA_WECHAT_APP_SECRET: "secret",
      },
    });

    const first = await service.pushDraft("content/hello", "main");
    const second = await service.pushDraft("content/hello", "main");

    expect(first.action).toBe("created");
    expect(second.action).toBe("updated");
    expect(wechat.uploadImage).toHaveBeenCalledTimes(2);
    expect(wechat.createDraft).toHaveBeenCalledTimes(1);
    expect(wechat.updateDraft).toHaveBeenCalledTimes(1);
    expect(service.database.listOperations()).toHaveLength(2);
    service.close();
  });
});

describe("FafaDatabase", () => {
  it("records operations", () => {
    const database = new FafaDatabase(":memory:");
    try {
      database.startOperation({ id: "op-1", type: "render", articleId: "article" });
      database.finishOperation("op-1");
      expect(database.listOperations()).toMatchObject([{ id: "op-1", status: "succeeded" }]);
    } finally {
      database.close();
    }
  });

  it("upserts draft and asset mappings", () => {
    const database = new FafaDatabase(":memory:");
    try {
      database.saveDraftDelivery({
        operationId: "op-1",
        articleId: "article",
        platform: "wechat",
        accountId: "main",
        mediaId: "media-1",
        buildHash: "hash-1",
        action: "created",
        deliveredAt: "2026-07-15T00:00:00.000Z",
      });
      expect(database.getDraftDelivery("article", "wechat", "main")?.mediaId).toBe("media-1");

      database.saveAssetUpload({
        accountId: "main",
        hash: "asset-hash",
        purpose: "inline",
        transformKey: "original",
        mediaId: "asset-media",
        url: "https://mmbiz.qpic.cn/image",
        createdAt: "2026-07-15T00:00:00.000Z",
      });
      expect(database.getAssetUpload("main", "asset-hash", "inline", "original")?.url).toContain("qpic");
    } finally {
      database.close();
    }
  });
});
