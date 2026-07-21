import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { readFile } from "node:fs/promises";
import { isIP } from "node:net";
import { basename, extname } from "node:path";
import { type AssetReference, FaFaError, type ResolvedAsset } from "@fafa/domain";
import { fileTypeFromBuffer } from "file-type";
import sharp from "sharp";

const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;
const MAX_WECHAT_ARTICLE_IMAGE_BYTES = 1 * 1024 * 1024;
const MAX_WECHAT_PERMANENT_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_WECHAT_IMAGE_BYTES = MAX_WECHAT_PERMANENT_IMAGE_BYTES;
const ARTICLE_IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/png"]);
const PERMANENT_IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/gif"]);

function assetError(message: string, details?: Record<string, unknown>): FaFaError {
  return new FaFaError("ASSET_INVALID", message, details);
}

function isPrivateIpv4(value: string): boolean {
  const parts = value.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return true;
  const [a, b] = parts as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

function isPrivateIp(value: string): boolean {
  if (isIP(value) === 4) return isPrivateIpv4(value);
  if (isIP(value) === 6) {
    const normalized = value.toLowerCase();
    return (
      normalized === "::1" ||
      normalized === "::" ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("fe8") ||
      normalized.startsWith("fe9") ||
      normalized.startsWith("fea") ||
      normalized.startsWith("feb")
    );
  }
  return true;
}

async function assertSafeRemoteUrl(url: URL): Promise<void> {
  if (url.protocol !== "https:") throw assetError(`Remote assets must use HTTPS: ${url}`);
  if (url.username || url.password) throw assetError(`Remote asset URLs cannot contain credentials: ${url}`);
  if (url.hostname === "localhost" || url.hostname.endsWith(".localhost")) {
    throw assetError(`Remote asset URL resolves to localhost: ${url}`);
  }
  const addresses = await lookup(url.hostname, { all: true, verbatim: true });
  if (addresses.length === 0 || addresses.some((entry) => isPrivateIp(entry.address))) {
    throw assetError(`Remote asset URL resolves to a private or invalid address: ${url}`);
  }
}

export async function fetchRemoteImage(source: string, fetcher: typeof fetch = fetch): Promise<Uint8Array> {
  let current = new URL(source);
  for (let redirectCount = 0; redirectCount <= 5; redirectCount += 1) {
    await assertSafeRemoteUrl(current);
    const response = await fetcher(current, { redirect: "manual", signal: AbortSignal.timeout(15_000) });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw assetError(`Remote image redirect has no location: ${current}`);
      current = new URL(location, current);
      continue;
    }
    if (!response.ok) throw assetError(`Remote image returned HTTP ${response.status}: ${current}`);
    const declaredLength = Number(response.headers.get("content-length") ?? "0");
    if (declaredLength > MAX_DOWNLOAD_BYTES) throw assetError(`Remote image is too large: ${current}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength === 0) throw assetError(`Remote image is empty: ${current}`);
    if (bytes.byteLength > MAX_DOWNLOAD_BYTES) throw assetError(`Remote image is too large: ${current}`);
    return bytes;
  }
  throw assetError(`Remote image exceeded redirect limit: ${source}`);
}

function extensionMimeType(filename: string): string | undefined {
  switch (extname(filename).toLowerCase()) {
    case ".svg":
      return "image/svg+xml";
    case ".webp":
      return "image/webp";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".png":
      return "image/png";
    case ".gif":
      return "image/gif";
    default:
      return undefined;
  }
}

async function normalizeImage(
  input: Uint8Array,
  mimeType: string,
  purpose: AssetReference["purpose"],
): Promise<{ bytes: Uint8Array; mimeType: string; extension: string; transformKey: string }> {
  let bytes = input;
  let outputMimeType = mimeType;
  let extension = mimeType === "image/jpeg" ? ".jpg" : `.${mimeType.split("/")[1] ?? "bin"}`;
  let transformKey = "original";
  const supportedMimeTypes = purpose === "inline" ? ARTICLE_IMAGE_MIME_TYPES : PERMANENT_IMAGE_MIME_TYPES;
  const maximumBytes =
    purpose === "inline" ? MAX_WECHAT_ARTICLE_IMAGE_BYTES : MAX_WECHAT_PERMANENT_IMAGE_BYTES;

  if (!supportedMimeTypes.has(mimeType)) {
    bytes = new Uint8Array(await sharp(input).png({ compressionLevel: 9 }).toBuffer());
    outputMimeType = "image/png";
    extension = ".png";
    transformKey = `${mimeType}-to-png`;
  }

  if (bytes.byteLength > maximumBytes) {
    if (outputMimeType === "image/gif") {
      throw assetError("Animated GIF exceeds 10 MiB and cannot be compressed without losing animation");
    }
    for (const quality of [85, 75, 65, 55, 45, 35]) {
      const candidate = new Uint8Array(
        await sharp(bytes).flatten({ background: "#ffffff" }).jpeg({ quality, mozjpeg: true }).toBuffer(),
      );
      bytes = candidate;
      outputMimeType = "image/jpeg";
      extension = ".jpg";
      transformKey = `${transformKey}+jpeg-${quality}`;
      if (bytes.byteLength <= maximumBytes) break;
    }
  }

  if (bytes.byteLength > maximumBytes) {
    throw assetError(
      purpose === "inline"
        ? "Article image remains larger than 1 MiB after normalization"
        : "Permanent image remains larger than 10 MiB after normalization",
    );
  }
  return { bytes, mimeType: outputMimeType, extension, transformKey };
}

export async function resolveAsset(
  reference: AssetReference,
  options: { fetcher?: typeof fetch } = {},
): Promise<ResolvedAsset> {
  const originalFilename = reference.resolvedPath
    ? basename(reference.resolvedPath)
    : basename(new URL(reference.remoteUrl as string).pathname) || `${reference.id}.img`;
  const input = reference.resolvedPath
    ? new Uint8Array(await readFile(reference.resolvedPath))
    : await fetchRemoteImage(reference.remoteUrl as string, options.fetcher);
  const detected = await fileTypeFromBuffer(input);
  const mimeType = detected?.mime ?? extensionMimeType(originalFilename);
  if (!mimeType?.startsWith("image/")) {
    throw assetError(`Asset is not a recognized image: ${reference.source}`);
  }
  const normalized = await normalizeImage(input, mimeType, reference.purpose);
  const hash = createHash("sha256").update(normalized.bytes).digest("hex");
  const filenameBase = basename(originalFilename, extname(originalFilename)) || reference.id;
  return {
    ...reference,
    hash,
    mimeType: normalized.mimeType,
    bytes: normalized.bytes,
    filename: `${filenameBase}${normalized.extension}`,
    transformKey: normalized.transformKey,
  };
}

export async function resolveAssets(references: AssetReference[]): Promise<ResolvedAsset[]> {
  return Promise.all(references.map((reference) => resolveAsset(reference)));
}

export function dataUrl(asset: ResolvedAsset): string {
  return `data:${asset.mimeType};base64,${Buffer.from(asset.bytes).toString("base64")}`;
}

export {
  MAX_DOWNLOAD_BYTES,
  MAX_WECHAT_ARTICLE_IMAGE_BYTES,
  MAX_WECHAT_IMAGE_BYTES,
  MAX_WECHAT_PERMANENT_IMAGE_BYTES,
};
