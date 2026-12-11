import { createHash } from "node:crypto";
import { access, readFile, realpath, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { FaFaError } from "@fafa/domain";
import { z } from "zod";
import { withFileLock, writeFileAtomically } from "./file-lock.js";
import { CONFIG_FILENAME, createProject, getFaFaHome } from "./index.js";

const LIBRARIES_FILENAME = "libraries.json";

const libraryEntrySchema = z.object({
  id: z
    .string()
    .min(1)
    .regex(/^[a-z0-9][a-z0-9-]*$/),
  name: z.string().min(1),
  root: z.string().min(1),
  addedAt: z.string().min(1),
  lastOpenedAt: z.string().min(1).optional(),
});

const libraryRegistrySchema = z.object({
  version: z.literal(1),
  lastActiveLibraryId: z.string().min(1).optional(),
  libraries: z.array(libraryEntrySchema).default([]),
});

export type LibraryRegistryEntry = z.infer<typeof libraryEntrySchema>;
export type LibraryRegistry = z.infer<typeof libraryRegistrySchema>;

export interface LibraryStatusSummary extends LibraryRegistryEntry {
  exists: boolean;
  hasConfig: boolean;
}

export interface RegisterLibraryInput {
  root: string;
  name?: string;
  initialize?: boolean;
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

function buildLibraryId(root: string): string {
  const hash = createHash("sha256").update(root).digest("hex").slice(0, 8);
  const rawSlug = basename(root)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return rawSlug ? `${rawSlug}-${hash}` : `lib-${hash}`;
}

async function summarizeLibrary(entry: LibraryRegistryEntry): Promise<LibraryStatusSummary> {
  const exists = await isDirectory(entry.root);
  const hasConfig = exists && (await pathExists(join(entry.root, CONFIG_FILENAME)));
  return { ...entry, exists, hasConfig };
}

export async function loadLibraryRegistry(home = getFaFaHome()): Promise<LibraryRegistry> {
  const path = join(home, LIBRARIES_FILENAME);
  if (!(await pathExists(path))) return { version: 1, libraries: [] };
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(await readFile(path, "utf8"));
  } catch {
    throw new FaFaError("CONFIG_INVALID", `Invalid library registry ${path}`);
  }
  const result = libraryRegistrySchema.safeParse(parsedJson);
  if (!result.success) {
    throw new FaFaError("CONFIG_INVALID", `Invalid library registry ${path}`, {
      issues: result.error.issues,
    });
  }
  return result.data;
}

export async function saveLibraryRegistry(registry: LibraryRegistry, home = getFaFaHome()): Promise<void> {
  const parsed = libraryRegistrySchema.parse(registry);
  const path = join(home, LIBRARIES_FILENAME);
  await writeFileAtomically(path, `${JSON.stringify(parsed, null, 2)}\n`, { mode: 0o600 });
}

export async function listRegisteredLibraries(home = getFaFaHome()): Promise<{
  lastActiveLibraryId?: string;
  libraries: LibraryStatusSummary[];
}> {
  const registry = await loadLibraryRegistry(home);
  const libraries = await Promise.all(registry.libraries.map((entry) => summarizeLibrary(entry)));
  return {
    ...(registry.lastActiveLibraryId ? { lastActiveLibraryId: registry.lastActiveLibraryId } : {}),
    libraries,
  };
}

export async function registerLibrary(
  input: RegisterLibraryInput,
  home = getFaFaHome(),
): Promise<{ library: LibraryStatusSummary; registry: LibraryRegistry }> {
  const resolved = resolve(input.root);
  if (!(await isDirectory(resolved))) {
    throw new FaFaError("CONFIG_INVALID", `Library directory does not exist: ${input.root}`);
  }
  const canonicalRoot = await realpath(resolved);
  const configPath = join(canonicalRoot, CONFIG_FILENAME);
  if (!(await pathExists(configPath))) {
    if (input.initialize) {
      await createProject(canonicalRoot);
    } else {
      throw new FaFaError("PROJECT_NOT_FOUND", `No ${CONFIG_FILENAME} found in ${canonicalRoot}`);
    }
  }

  const registryPath = join(home, LIBRARIES_FILENAME);
  const { entry, updated } = await withFileLock(registryPath, async () => {
    const now = new Date().toISOString();
    const registry = await loadLibraryRegistry(home);
    const existing = registry.libraries.find((candidate) => candidate.root === canonicalRoot);
    const displayName = input.name?.trim() || existing?.name || basename(canonicalRoot) || canonicalRoot;

    let nextEntry: LibraryRegistryEntry;
    let libraries: LibraryRegistryEntry[];
    if (existing) {
      nextEntry = {
        ...existing,
        name: displayName,
        lastOpenedAt: now,
      };
      libraries = registry.libraries.map((item) => (item.id === existing.id ? nextEntry : item));
    } else {
      let id = buildLibraryId(canonicalRoot);
      let suffix = 1;
      while (registry.libraries.some((item) => item.id === id)) {
        suffix += 1;
        id = `${buildLibraryId(canonicalRoot)}-${suffix}`;
      }
      nextEntry = {
        id,
        name: displayName,
        root: canonicalRoot,
        addedAt: now,
        lastOpenedAt: now,
      };
      libraries = [...registry.libraries, nextEntry];
    }

    const nextRegistry: LibraryRegistry = {
      version: 1,
      lastActiveLibraryId: nextEntry.id,
      libraries,
    };
    await saveLibraryRegistry(nextRegistry, home);
    return { entry: nextEntry, updated: nextRegistry };
  });

  return {
    library: await summarizeLibrary(entry),
    registry: updated,
  };
}

export async function touchLibrary(libraryId: string, home = getFaFaHome()): Promise<LibraryRegistry> {
  const registryPath = join(home, LIBRARIES_FILENAME);
  return withFileLock(registryPath, async () => {
    const registry = await loadLibraryRegistry(home);
    const exists = registry.libraries.some((entry) => entry.id === libraryId);
    if (!exists) {
      throw new FaFaError("PROJECT_NOT_FOUND", `Library ${libraryId} is not registered`);
    }
    const now = new Date().toISOString();
    const updated: LibraryRegistry = {
      version: 1,
      lastActiveLibraryId: libraryId,
      libraries: registry.libraries.map((entry) =>
        entry.id === libraryId ? { ...entry, lastOpenedAt: now } : entry,
      ),
    };
    await saveLibraryRegistry(updated, home);
    return updated;
  });
}

export async function removeRegisteredLibrary(
  libraryId: string,
  home = getFaFaHome(),
): Promise<LibraryRegistry> {
  const registryPath = join(home, LIBRARIES_FILENAME);
  return withFileLock(registryPath, async () => {
    const registry = await loadLibraryRegistry(home);
    const libraries = registry.libraries.filter((entry) => entry.id !== libraryId);
    const lastActiveLibraryId =
      registry.lastActiveLibraryId && registry.lastActiveLibraryId !== libraryId
        ? registry.lastActiveLibraryId
        : libraries[0]?.id;
    const updated: LibraryRegistry = {
      version: 1,
      ...(lastActiveLibraryId ? { lastActiveLibraryId } : {}),
      libraries,
    };
    await saveLibraryRegistry(updated, home);
    return updated;
  });
}

export { LIBRARIES_FILENAME };
