import { afterEach, describe, expect, it } from "vitest";
import { FafaDatabase } from "./index";

const databases: FafaDatabase[] = [];

afterEach(() => {
  for (const database of databases.splice(0)) database.close();
});

describe("FafaDatabase", () => {
  it("records operations", () => {
    const database = new FafaDatabase(":memory:");
    databases.push(database);
    database.startOperation({ id: "op-1", type: "render", articleId: "article" });
    database.finishOperation("op-1");
    expect(database.listOperations()).toMatchObject([{ id: "op-1", status: "succeeded" }]);
  });

  it("upserts draft and asset mappings", () => {
    const database = new FafaDatabase(":memory:");
    databases.push(database);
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
  });
});
