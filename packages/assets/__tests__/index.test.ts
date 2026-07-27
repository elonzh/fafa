import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MAX_WECHAT_ARTICLE_IMAGE_BYTES, fetchRemoteImage, resolveAsset } from "../src/index";

const onePixelPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nL8AAAAASUVORK5CYII=",
  "base64",
);

describe("resolveAsset", () => {
  it("hashes and identifies local images", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-assets-"));
    const path = join(root, "pixel.png");
    await writeFile(path, onePixelPng);
    const asset = await resolveAsset({
      id: "pixel",
      source: "pixel.png",
      origin: "article",
      purpose: "inline",
      resolvedPath: path,
    });
    expect(asset.mimeType).toBe("image/png");
    expect(asset.hash).toHaveLength(64);
  });

  it("rejects non-HTTPS remote images before fetching", async () => {
    await expect(fetchRemoteImage("http://example.com/image.png")).rejects.toThrow("must use HTTPS");
  });

  it("normalizes oversized article images to the uploadimg contract", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-assets-"));
    const path = join(root, "large.png");
    const input = await sharp({
      create: {
        width: 2_000,
        height: 2_000,
        channels: 4,
        background: { r: 37, g: 99, b: 235, alpha: 0.6 },
      },
    })
      .png({ compressionLevel: 0 })
      .toBuffer();
    expect(input.byteLength).toBeGreaterThan(MAX_WECHAT_ARTICLE_IMAGE_BYTES);
    await writeFile(path, input);

    const asset = await resolveAsset({
      id: "large",
      source: "large.png",
      origin: "article",
      purpose: "inline",
      resolvedPath: path,
    });

    expect(asset.mimeType).toBe("image/jpeg");
    expect(asset.bytes.byteLength).toBeLessThanOrEqual(MAX_WECHAT_ARTICLE_IMAGE_BYTES);
    expect(asset.transformKey).toContain("jpeg-");
  });
});
