import type { IncomingMessage } from "node:http";
import { CSRF_HEADER_NAME, CSRF_HEADER_VALUE } from "./constants.js";

export function isValidHostHeader(hostHeader: string | undefined, port: number): boolean {
  if (!hostHeader) return false;
  const normalized = hostHeader.trim().toLowerCase();
  const allowed = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  if (port === 80) {
    allowed.add("127.0.0.1");
    allowed.add("localhost");
  }
  return allowed.has(normalized);
}

export function isValidOriginHeader(
  originHeader: string | undefined,
  port: number,
  hostHeader?: string,
): boolean {
  if (!originHeader) return true;
  const normalized = originHeader.trim().toLowerCase();
  if (hostHeader) {
    const normalizedHost = hostHeader.trim().toLowerCase();
    const expectedOrigin = `http://${normalizedHost}`;
    if (normalized === expectedOrigin) return true;
    if (port === 80 && (normalized === `${expectedOrigin}:80` || expectedOrigin === `${normalized}:80`)) {
      return true;
    }
    return false;
  }
  const allowed = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);
  if (port === 80) {
    allowed.add("http://127.0.0.1");
    allowed.add("http://localhost");
  }
  return allowed.has(normalized);
}

export function isValidSameSiteHeaders(request: IncomingMessage, port: number): boolean {
  const origin = typeof request.headers.origin === "string" ? request.headers.origin : undefined;
  const host = typeof request.headers.host === "string" ? request.headers.host : undefined;
  if (!isValidOriginHeader(origin, port, host)) return false;

  const secFetchSite =
    typeof request.headers["sec-fetch-site"] === "string"
      ? request.headers["sec-fetch-site"].trim().toLowerCase()
      : undefined;
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return false;
  }

  return true;
}

export function isValidWriteSecurityHeaders(request: IncomingMessage, port: number): boolean {
  if (!isValidSameSiteHeaders(request, port)) return false;
  const csrfHeader = request.headers[CSRF_HEADER_NAME];
  return typeof csrfHeader === "string" && csrfHeader.trim().toLowerCase() === CSRF_HEADER_VALUE;
}
