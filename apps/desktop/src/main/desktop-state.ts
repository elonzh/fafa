import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { RecentProject } from "../shared.js";

interface DesktopState {
  version: 1;
  recentProjects: RecentProject[];
}

const EMPTY_STATE: DesktopState = { version: 1, recentProjects: [] };
const MAX_RECENT_PROJECTS = 10;

function parseState(value: unknown): DesktopState {
  if (!value || typeof value !== "object") return EMPTY_STATE;
  const candidate = value as Partial<DesktopState>;
  if (candidate.version !== 1 || !Array.isArray(candidate.recentProjects)) return EMPTY_STATE;
  const recentProjects = candidate.recentProjects.flatMap((project) => {
    if (
      !project ||
      typeof project !== "object" ||
      typeof (project as RecentProject).path !== "string" ||
      typeof (project as RecentProject).openedAt !== "string"
    ) {
      return [];
    }
    return [
      {
        path: resolve((project as RecentProject).path),
        openedAt: (project as RecentProject).openedAt,
      },
    ];
  });
  return { version: 1, recentProjects: recentProjects.slice(0, MAX_RECENT_PROJECTS) };
}

export class DesktopStateStore {
  readonly path: string;

  constructor(path: string) {
    this.path = path;
  }

  async listRecentProjects(): Promise<RecentProject[]> {
    return (await this.read()).recentProjects;
  }

  async rememberProject(path: string, openedAt = new Date().toISOString()): Promise<RecentProject[]> {
    const normalizedPath = resolve(path);
    const state = await this.read();
    const recentProjects = [
      { path: normalizedPath, openedAt },
      ...state.recentProjects.filter((project) => project.path !== normalizedPath),
    ].slice(0, MAX_RECENT_PROJECTS);
    await this.write({ version: 1, recentProjects });
    return recentProjects;
  }

  async forgetProject(path: string): Promise<RecentProject[]> {
    const normalizedPath = resolve(path);
    const state = await this.read();
    const recentProjects = state.recentProjects.filter((project) => project.path !== normalizedPath);
    if (recentProjects.length !== state.recentProjects.length) {
      await this.write({ version: 1, recentProjects });
    }
    return recentProjects;
  }

  private async read(): Promise<DesktopState> {
    try {
      return parseState(JSON.parse(await readFile(this.path, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT" || error instanceof SyntaxError) {
        return EMPTY_STATE;
      }
      throw error;
    }
  }

  private async write(state: DesktopState): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 });
    const temporaryPath = `${this.path}.${process.pid}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
    await rename(temporaryPath, this.path);
  }
}
