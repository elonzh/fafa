import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { access, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { join } from "node:path";
import {
  CSRF_HEADER_NAME,
  CSRF_HEADER_VALUE,
  DAEMON_SECRET_FILENAME,
  SESSION_COOKIE_NAME,
  TICKET_TTL_MS,
} from "./constants.js";

function timingSafeStringEqual(left: string, right: string): boolean {
  const leftBuf = Buffer.from(left, "utf8");
  const rightBuf = Buffer.from(right, "utf8");
  if (leftBuf.length !== rightBuf.length) return false;
  return timingSafeEqual(leftBuf, rightBuf);
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function loadOrCreateDaemonSecret(home: string): Promise<string> {
  const secretPath = join(home, DAEMON_SECRET_FILENAME);
  if (await fileExists(secretPath)) {
    const existing = (await readFile(secretPath, "utf8")).trim();
    if (/^[a-f0-9]{64}$/i.test(existing)) return existing;
  }
  await mkdir(home, { recursive: true, mode: 0o700 });
  const secret = randomBytes(32).toString("hex");
  const tempPath = `${secretPath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tempPath, `${secret}\n`, { mode: 0o600 });
  await rename(tempPath, secretPath);
  return secret;
}

export function deriveSessionToken(secret: string): string {
  return createHmac("sha256", secret).update("fafa-web-session-v1").digest("hex");
}

export function parseCookieHeader(headerValue: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!headerValue) return result;
  for (const part of headerValue.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (key) result[key] = value;
  }
  return result;
}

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

export function isValidOriginHeader(originHeader: string | undefined, port: number): boolean {
  if (!originHeader) return true;
  const normalized = originHeader.trim().toLowerCase();
  const allowed = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);
  if (port === 80) {
    allowed.add("http://127.0.0.1");
    allowed.add("http://localhost");
  }
  return allowed.has(normalized);
}

export function isValidWriteSecurityHeaders(request: IncomingMessage, port: number): boolean {
  const origin = typeof request.headers.origin === "string" ? request.headers.origin : undefined;
  if (!isValidOriginHeader(origin, port)) return false;

  const secFetchSite =
    typeof request.headers["sec-fetch-site"] === "string"
      ? request.headers["sec-fetch-site"].trim().toLowerCase()
      : undefined;
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return false;
  }

  const csrfHeader = request.headers[CSRF_HEADER_NAME];
  return typeof csrfHeader === "string" && csrfHeader.trim().toLowerCase() === CSRF_HEADER_VALUE;
}

export class AuthManager {
  private readonly sessionToken: string;
  private readonly tickets = new Map<string, number>();

  constructor(private readonly secret: string) {
    this.sessionToken = deriveSessionToken(secret);
  }

  private pruneExpiredTickets(now = Date.now()): void {
    for (const [ticket, expiresAt] of this.tickets.entries()) {
      if (expiresAt <= now) this.tickets.delete(ticket);
    }
  }

  issueTicket(ttlMs = TICKET_TTL_MS): string {
    const now = Date.now();
    this.pruneExpiredTickets(now);
    const ticket = randomBytes(24).toString("hex");
    this.tickets.set(ticket, now + ttlMs);
    return ticket;
  }

  consumeTicket(ticket: string): boolean {
    const trimmed = ticket.trim();
    if (!trimmed) return false;
    const now = Date.now();
    this.pruneExpiredTickets(now);
    for (const [candidate, expiresAt] of this.tickets.entries()) {
      if (timingSafeStringEqual(candidate, trimmed)) {
        this.tickets.delete(candidate);
        return expiresAt > now;
      }
    }
    return false;
  }

  verifyLocalSecret(candidate: string): boolean {
    const trimmed = candidate.trim();
    if (!trimmed) return false;
    return timingSafeStringEqual(this.secret, trimmed) || timingSafeStringEqual(this.sessionToken, trimmed);
  }

  isAuthenticatedRequest(request: IncomingMessage): boolean {
    const cookies = parseCookieHeader(request.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    if (cookieToken && timingSafeStringEqual(cookieToken, this.sessionToken)) {
      return true;
    }
    const authHeader = request.headers.authorization;
    if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
      const token = authHeader.slice("Bearer ".length).trim();
      return (
        Boolean(token) &&
        (timingSafeStringEqual(token, this.secret) || timingSafeStringEqual(token, this.sessionToken))
      );
    }
    return false;
  }

  buildSessionCookieHeader(): string {
    return `${SESSION_COOKIE_NAME}=${this.sessionToken}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`;
  }

  getSecretForLocalCli(): string {
    return this.secret;
  }
}
