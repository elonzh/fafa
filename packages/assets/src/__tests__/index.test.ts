import { mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MAX_DOWNLOAD_BYTES, MAX_WECHAT_ARTICLE_IMAGE_BYTES, fetchRemoteImage, resolveAsset } from "../index";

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

  it("rejects IPv4-mapped IPv6 and CGNAT private addresses before fetching", async () => {
    await expect(fetchRemoteImage("https://[::ffff:127.0.0.1]/img.png")).rejects.toThrow(
      "private or invalid",
    );
    await expect(fetchRemoteImage("https://100.64.0.1/img.png")).rejects.toThrow("private or invalid");
  });

  it("aborts streaming remote images once bytes exceed MAX_DOWNLOAD_BYTES without content-length", async () => {
    let chunksPulled = 0;
    const chunk = new Uint8Array(4 * 1024 * 1024);
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        controller.enqueue(chunk);
      },
    });
    const fakeFetch: typeof fetch = async () => new Response(stream, { status: 200 });

    await expect(fetchRemoteImage("https://1.1.1.1/huge.png", fakeFetch)).rejects.toThrow("too large");
    expect(chunksPulled).toBeLessThanOrEqual(Math.ceil(MAX_DOWNLOAD_BYTES / chunk.byteLength) + 2);
  });

  it("rejects local asset symlinks escaping projectRoot", async () => {
    if (process.platform === "win32") return;
    const projectRoot = await mkdtemp(join(tmpdir(), "fafa-assets-proj-"));
    const outside = await mkdtemp(join(tmpdir(), "fafa-assets-out-"));
    const outsideImage = join(outside, "secret.png");
    await writeFile(outsideImage, onePixelPng);
    const linked = join(projectRoot, "linked.png");
    await symlink(outsideImage, linked);

    await expect(
      resolveAsset(
        {
          id: "linked",
          source: "linked.png",
          origin: "article",
          purpose: "inline",
          resolvedPath: linked,
        },
        { projectRoot },
      ),
    ).rejects.toThrow("escapes project root via symlink");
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
