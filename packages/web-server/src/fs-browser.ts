import { access, readdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { CONFIG_FILENAME } from "@fafa/config";
import { FaFaError } from "@fafa/domain";

export interface DirectoryBrowseEntry {
  name: string;
  path: string;
  hasConfig: boolean;
}

export interface DirectoryBrowseResult {
  currentPath: string;
  parentPath: string | null;
  homePath: string;
  hasConfig: boolean;
  entries: DirectoryBrowseEntry[];
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function browseLocalDirectories(
  requestedPath?: string,
  options: { includeHidden?: boolean } = {},
): Promise<DirectoryBrowseResult> {
  const homePath = await realpath(homedir()).catch(() => resolve(homedir()));
  const target = requestedPath?.trim() ? resolve(requestedPath.trim()) : homePath;
  let canonical: string;
  try {
    const stats = await stat(target);
    if (!stats.isDirectory()) {
      throw new FaFaError("CONFIG_INVALID", `Not a directory: ${target}`);
    }
    canonical = await realpath(target);
  } catch (error) {
    if (error instanceof FaFaError) throw error;
    throw new FaFaError("CONFIG_INVALID", `Directory not accessible: ${target}`);
  }

  const parentCandidate = dirname(canonical);
  const parentPath = parentCandidate !== canonical ? parentCandidate : null;
  const hasConfig = await pathExists(join(canonical, CONFIG_FILENAME));

  const dirents = await readdir(canonical, { withFileTypes: true }).catch(() => []);
  const subdirs = dirents
    .filter((entry) => entry.isDirectory())
    .filter((entry) => options.includeHidden || !entry.name.startsWith("."))
    .sort((left, right) => left.name.localeCompare(right.name));

  const entries = await Promise.all(
    subdirs.map(async (entry) => {
      const fullPath = join(canonical, entry.name);
      return {
        name: entry.name,
        path: fullPath,
        hasConfig: await pathExists(join(fullPath, CONFIG_FILENAME)),
      };
    }),
  );

  return {
    currentPath: canonical,
    parentPath,
    homePath,
    hasConfig,
    entries,
  };
}
