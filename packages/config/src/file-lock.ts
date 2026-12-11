import { randomUUID } from "node:crypto";
import { mkdir, open, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const inProcessQueues = new Map<string, Promise<unknown>>();
const DEFAULT_LOCK_TIMEOUT_MS = 15_000;
const STALE_LOCK_AGE_MS = 60_000;
const LOCK_POLL_MS = 20;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function acquireLockFile(lockPath: string, timeoutMs: number): Promise<void> {
  await mkdir(dirname(lockPath), { recursive: true, mode: 0o700 });
  const deadline = Date.now() + timeoutMs;

  while (true) {
    try {
      const handle = await open(lockPath, "wx", 0o600);
      try {
        await handle.writeFile(
          `${JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() })}\n`,
          "utf8",
        );
      } finally {
        await handle.close();
      }
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      try {
        const info = await stat(lockPath);
        if (Date.now() - info.mtimeMs > STALE_LOCK_AGE_MS) {
          await rm(lockPath, { force: true });
          continue;
        }
      } catch (statError) {
        if ((statError as NodeJS.ErrnoException).code === "ENOENT") continue;
      }
      if (Date.now() >= deadline) {
        throw new Error(`Timed out waiting for lock ${lockPath}`, { cause: error });
      }
      await sleep(LOCK_POLL_MS);
    }
  }
}

export async function withFileLock<T>(
  targetPath: string,
  operation: () => Promise<T>,
  options: { timeoutMs?: number } = {},
): Promise<T> {
  const lockPath = `${targetPath}.lock`;
  const timeoutMs = options.timeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS;
  const previous = inProcessQueues.get(lockPath) ?? Promise.resolve();
  let releaseQueue: (() => void) | undefined;
  const currentQueue = new Promise<void>((resolve) => {
    releaseQueue = resolve;
  });
  const chained = previous.catch(() => undefined).then(() => currentQueue);
  inProcessQueues.set(lockPath, chained);

  await previous.catch(() => undefined);
  let acquired = false;
  try {
    await acquireLockFile(lockPath, timeoutMs);
    acquired = true;
    return await operation();
  } finally {
    if (acquired) {
      await rm(lockPath, { force: true }).catch(() => {});
    }
    releaseQueue?.();
    if (inProcessQueues.get(lockPath) === chained) {
      inProcessQueues.delete(lockPath);
    }
  }
}

export async function writeFileAtomically(
  filePath: string,
  content: string,
  options: { mode?: number } = {},
): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true, mode: 0o700 });
  const temporaryPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryPath, content, options.mode ? { mode: options.mode } : "utf8");
    await rename(temporaryPath, filePath);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
}
