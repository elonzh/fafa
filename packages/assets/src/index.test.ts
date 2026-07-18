import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fetchRemoteImage, resolveAsset } from "./index";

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
});
