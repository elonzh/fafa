import { access, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { getFaFaHome, writeFileAtomically } from "@fafa/config";
import { DAEMON_STATE_FILENAME } from "./constants.js";
import type { DaemonStateRecord } from "./types.js";

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export function daemonStatePath(home = getFaFaHome()): string {
  return join(home, DAEMON_STATE_FILENAME);
}

export async function writeDaemonState(record: DaemonStateRecord, home = getFaFaHome()): Promise<void> {
  const target = daemonStatePath(home);
  await writeFileAtomically(target, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
}

export async function readDaemonState(home = getFaFaHome()): Promise<DaemonStateRecord | null> {
  const target = daemonStatePath(home);
  if (!(await fileExists(target))) return null;
  try {
    const parsed = JSON.parse(await readFile(target, "utf8")) as Partial<DaemonStateRecord>;
    if (
      parsed.version !== 1 ||
      typeof parsed.pid !== "number" ||
      typeof parsed.host !== "string" ||
      typeof parsed.port !== "number"
    ) {
      return null;
    }
    return parsed as DaemonStateRecord;
  } catch {
    return null;
  }
}

export async function clearDaemonState(expectedPid?: number, home = getFaFaHome()): Promise<void> {
  const existing = await readDaemonState(home);
  if (expectedPid !== undefined && existing && existing.pid !== expectedPid) {
    return;
  }
  await rm(daemonStatePath(home), { force: true }).catch(() => {});
}

export function isProcessRunning(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export async function probeRunningDaemon(home = getFaFaHome()): Promise<{
  running: boolean;
  state: DaemonStateRecord | null;
  url?: string;
}> {
  const state = await readDaemonState(home);
  if (!state) return { running: false, state: null };
  if (!isProcessRunning(state.pid)) {
    return { running: false, state };
  }
  const url = `http://${state.host}:${state.port}`;
  try {
    const response = await fetch(`${url}/api/health`, {
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) return { running: false, state };
    const body = (await response.json()) as {
      ok?: boolean;
      data?: { pid?: number; instanceId?: string };
    };
    const instanceMatches =
      !state.instanceId || !body.data?.instanceId || body.data.instanceId === state.instanceId;
    if (body.ok && body.data?.pid === state.pid && instanceMatches) {
      return { running: true, state, url };
    }
    return { running: false, state };
  } catch {
    return { running: false, state };
  }
}
