import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { readFile, realpath } from "node:fs/promises";
import { isIP } from "node:net";
import { basename, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { type AssetReference, FaFaError, type ResolvedAsset } from "@fafa/domain";
import { fileTypeFromBuffer } from "file-type";
import sharp from "sharp";

const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;
const MAX_WECHAT_ARTICLE_IMAGE_BYTES = 1 * 1024 * 1024;
const MAX_WECHAT_PERMANENT_IMAGE_BYTES = 10 * 1024 * 1024;
const ARTICLE_IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/png"]);
const PERMANENT_IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/gif"]);

function assetError(message: string, details?: Record<string, unknown>): FaFaError {
  return new FaFaError("ASSET_INVALID", message, details);
}

function isPathInsideRoot(root: string, candidate: string): boolean {
  const rel = relative(resolve(root), resolve(candidate));
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`));
}

function isPrivateIpv4(value: string): boolean {
  const parts = value.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return true;
  }
  const [a, b, c] = parts as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT 100.64.0.0/10
    (a === 169 && b === 254) || // Link-local
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) || // IETF / TEST-NET-1
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) || // Benchmarking
    (a === 198 && b === 51 && c === 100) || // TEST-NET-2
    (a === 203 && b === 0 && c === 113) || // TEST-NET-3
    a >= 224
  );
}

function parseIpv6Part(part: string): number[] | undefined {
  if (!part) return [];
  const tokens = part.split(":");
  const groups: number[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] as string;
    if (token.includes(".")) {
      if (index !== tokens.length - 1 || isIP(token) !== 4) return undefined;
      const octets = token.split(".").map(Number);
      groups.push(((octets[0] as number) << 8) | (octets[1] as number));
      groups.push(((octets[2] as number) << 8) | (octets[3] as number));
    } else {
      if (!/^[0-9a-f]{1,4}$/.test(token)) return undefined;
      groups.push(Number.parseInt(token, 16));
    }
  }
  return groups;
}

function expandIpv6(value: string): number[] | undefined {
  const zoneIndex = value.indexOf("%");
  const raw = (zoneIndex >= 0 ? value.slice(0, zoneIndex) : value).toLowerCase();
  const halves = raw.split("::");
  if (halves.length > 2) return undefined;

  const left = parseIpv6Part(halves[0] ?? "");
  const right = halves.length === 2 ? parseIpv6Part(halves[1] ?? "") : [];
  if (!left || !right) return undefined;
  if (halves.length === 1) {
    return left.length === 8 ? left : undefined;
  }
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return undefined;
  return [...left, ...Array.from({ length: missing }, () => 0), ...right];
}

function isPrivateIp(value: string): boolean {
  const family = isIP(value);
  if (family === 4) return isPrivateIpv4(value);
  if (family === 6) {
    const groups = expandIpv6(value);
    if (!groups) return true;
    const [g0, g1, g2, g3, g4, g5, g6, g7] = groups as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    // Unspecified :: and loopback ::1
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && g7 <= 1) {
      return true;
    }
    // IPv4-mapped ::ffff:0:0/96 or IPv4-compatible ::/96
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0xffff || g5 === 0)) {
      const ipv4 = `${(g6 >> 8) & 0xff}.${g6 & 0xff}.${(g7 >> 8) & 0xff}.${g7 & 0xff}`;
      return isPrivateIpv4(ipv4);
    }
    // Unique local fc00::/7
    if ((g0 & 0xfe00) === 0xfc00) return true;
    // Link-local fe80::/10 and site-local fec0::/10
    if ((g0 & 0xffc0) === 0xfe80 || (g0 & 0xffc0) === 0xfec0) return true;
    // Multicast ff00::/8
    if ((g0 & 0xff00) === 0xff00) return true;
    // Documentation 2001:db8::/32
    if (g0 === 0x2001 && g1 === 0x0db8) return true;
    // NAT64 well-known prefix 64:ff9b::/96
    if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
      const ipv4 = `${(g6 >> 8) & 0xff}.${g6 & 0xff}.${(g7 >> 8) & 0xff}.${g7 & 0xff}`;
      return isPrivateIpv4(ipv4);
    }
    return false;
  }
  return true;
}

async function assertSafeRemoteUrl(url: URL): Promise<void> {
  if (url.protocol !== "https:") throw assetError(`Remote assets must use HTTPS: ${url}`);
  if (url.username || url.password) throw assetError(`Remote asset URLs cannot contain credentials: ${url}`);
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (hostname === "localhost" || hostname.endsWith(".localhost")) {
    throw assetError(`Remote asset URL resolves to localhost: ${url}`);
  }
  if (isIP(hostname) !== 0) {
    if (isPrivateIp(hostname)) {
      throw assetError(`Remote asset URL resolves to a private or invalid address: ${url}`);
    }
    return;
  }
  const addresses = await lookup(hostname, { all: true, verbatim: true });
  if (addresses.length === 0 || addresses.some((entry) => isPrivateIp(entry.address))) {
    throw assetError(`Remote asset URL resolves to a private or invalid address: ${url}`);
  }
}

async function readBoundedResponseBytes(response: Response, url: URL, maxBytes: number): Promise<Uint8Array> {
  const declaredLength = Number(response.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await response.body?.cancel().catch(() => {});
    throw assetError(`Remote image is too large: ${url}`);
  }
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) throw assetError(`Remote image is too large: ${url}`);
    return bytes;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw assetError(`Remote image is too large: ${url}`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

export async function fetchRemoteImage(source: string, fetcher: typeof fetch = fetch): Promise<Uint8Array> {
  let current = new URL(source);
  for (let redirectCount = 0; redirectCount <= 5; redirectCount += 1) {
    await assertSafeRemoteUrl(current);
    const response = await fetcher(current, { redirect: "manual", signal: AbortSignal.timeout(15_000) });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => {});
      const location = response.headers.get("location");
      if (!location) throw assetError(`Remote image redirect has no location: ${current}`);
      current = new URL(location, current);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw assetError(`Remote image returned HTTP ${response.status}: ${current}`);
    }
    const bytes = await readBoundedResponseBytes(response, current, MAX_DOWNLOAD_BYTES);
    if (bytes.byteLength === 0) throw assetError(`Remote image is empty: ${current}`);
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
  options: { fetcher?: typeof fetch; projectRoot?: string } = {},
): Promise<ResolvedAsset> {
  const originalFilename = reference.resolvedPath
    ? basename(reference.resolvedPath)
    : basename(new URL(reference.remoteUrl as string).pathname) || `${reference.id}.img`;

  let localPath = reference.resolvedPath;
  if (localPath && options.projectRoot) {
    const [canonicalRoot, canonicalAsset] = await Promise.all([
      realpath(resolve(options.projectRoot)),
      realpath(localPath),
    ]);
    if (!isPathInsideRoot(canonicalRoot, canonicalAsset)) {
      throw assetError(`Asset escapes project root via symlink: ${reference.source}`);
    }
    localPath = canonicalAsset;
  }

  const input = localPath
    ? new Uint8Array(await readFile(localPath))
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

export function dataUrl(asset: ResolvedAsset): string {
  return `data:${asset.mimeType};base64,${Buffer.from(asset.bytes).toString("base64")}`;
}

export { MAX_DOWNLOAD_BYTES, MAX_WECHAT_ARTICLE_IMAGE_BYTES, MAX_WECHAT_PERMANENT_IMAGE_BYTES };
