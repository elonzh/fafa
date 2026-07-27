import { resolve } from "node:path";
import { resolveAsset } from "@fafa/assets";
import { resolveWechatCredential } from "@fafa/config";
import { MemoryTokenStore, WechatOfficialAccountClient } from "@fafa/wechat-client";
import { describe, expect, it } from "vitest";

const integrationEnabled = process.env.FAFA_WECHAT_INTEGRATION === "1";
const integrationHome = resolve(process.env.FAFA_WECHAT_INTEGRATION_HOME ?? ".fafa/integration-home");
const integrationAccount = process.env.FAFA_WECHAT_INTEGRATION_ACCOUNT ?? "wechat-test";

describe.runIf(integrationEnabled)("WeChat live integration", () => {
  it("probes, uploads material, creates and updates a draft, then removes remote fixtures", async () => {
    const credential = await resolveWechatCredential(integrationAccount, integrationHome);
    const client = new WechatOfficialAccountClient(new MemoryTokenStore());
    let draftMediaId: string | undefined;
    let imageMediaId: string | undefined;
    let operationError: unknown;

    try {
      await expect(client.probeDraftCapability(credential)).resolves.toMatchObject({
        ok: true,
        draftApi: true,
      });

      const coverPath = resolve("examples/getting-started/content/hello-fafa/cover.svg");
      const cover = await resolveAsset({
        id: "wechat-integration-cover",
        source: coverPath,
        origin: "shared",
        purpose: "cover",
        resolvedPath: coverPath,
      });
      const upload = await client.uploadPermanentImage(credential, {
        bytes: cover.bytes,
        filename: cover.filename,
        mimeType: cover.mimeType,
      });
      imageMediaId = upload.mediaId;
      expect(upload.url).toMatch(/^https:\/\//);

      const marker = new Date().toISOString();
      const article = {
        title: `FaFa 集成测试 ${marker.slice(0, 19)}`,
        author: "FaFa",
        digest: "由 FaFa 自动创建并在测试结束时删除的微信公众号草稿。",
        content: `<p>FaFa 微信草稿集成测试：${marker}</p>`,
        thumbMediaId: imageMediaId,
        needOpenComment: false,
        onlyFansCanComment: false,
      };
      draftMediaId = await client.createDraft(credential, article);
      expect(draftMediaId).toBeTruthy();

      await expect(
        client.updateDraft(credential, draftMediaId, {
          ...article,
          content: `${article.content}<p>草稿更新验证通过。</p>`,
        }),
      ).resolves.toBeUndefined();
    } catch (error) {
      operationError = error;
    }

    const errors: unknown[] = operationError ? [operationError] : [];
    if (draftMediaId) {
      try {
        await client.deleteDraft(credential, draftMediaId);
      } catch (error) {
        errors.push(error);
      }
    }
    if (imageMediaId) {
      try {
        await client.deletePermanentMaterial(credential, imageMediaId);
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) {
      throw new AggregateError(errors, "WeChat integration or fixture cleanup failed");
    }
  }, 120_000);
});
