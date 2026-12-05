import { mkdir, mkdtemp, readFile, realpath, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createProject,
  listRegisteredLibraries,
  loadLibraryRegistry,
  registerLibrary,
  removeRegisteredLibrary,
  touchLibrary,
} from "../index";

describe("library registry", () => {
  it("returns an empty registry when libraries.json does not exist", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-lib-home-"));
    const registry = await loadLibraryRegistry(home);
    expect(registry).toEqual({ version: 1, libraries: [] });
  });

  it("registers existing projects, deduplicates by canonical root, and initializes when requested", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-lib-home-"));
    const existingRoot = await realpath(await mkdtemp(join(tmpdir(), "fafa-lib-existing-")));
    const uninitializedRoot = await realpath(await mkdtemp(join(tmpdir(), "fafa-lib-init-")));
    await createProject(existingRoot);

    await expect(registerLibrary({ root: uninitializedRoot }, home)).rejects.toThrow("No fafa.config.yaml");

    const first = await registerLibrary({ root: existingRoot, name: "社区公众号" }, home);
    expect(first.library.root).toBe(existingRoot);
    expect(first.library.name).toBe("社区公众号");
    expect(first.library.exists).toBe(true);
    expect(first.library.hasConfig).toBe(true);
    expect(first.registry.lastActiveLibraryId).toBe(first.library.id);

    const duplicate = await registerLibrary({ root: existingRoot }, home);
    expect(duplicate.library.id).toBe(first.library.id);
    expect(duplicate.library.name).toBe("社区公众号");
    expect(duplicate.registry.libraries).toHaveLength(1);

    const initialized = await registerLibrary({ root: uninitializedRoot, initialize: true }, home);
    expect(initialized.library.hasConfig).toBe(true);
    expect(initialized.registry.libraries).toHaveLength(2);
    expect(initialized.registry.lastActiveLibraryId).toBe(initialized.library.id);

    const fileStats = await stat(join(home, "libraries.json"));
    if (process.platform !== "win32") {
      expect(fileStats.mode & 0o777).toBe(0o600);
    }

    await touchLibrary(first.library.id, home);
    const listed = await listRegisteredLibraries(home);
    expect(listed.lastActiveLibraryId).toBe(first.library.id);
    expect(listed.libraries).toHaveLength(2);
  });

  it("marks deleted folders as missing and removes only registry metadata without touching disk", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-lib-home-"));
    const rootA = await realpath(await mkdtemp(join(tmpdir(), "fafa-lib-a-")));
    const rootB = await realpath(await mkdtemp(join(tmpdir(), "fafa-lib-b-")));
    await createProject(rootA);
    await createProject(rootB);

    const a = await registerLibrary({ root: rootA }, home);
    const b = await registerLibrary({ root: rootB }, home);

    await rm(rootB, { recursive: true, force: true });
    const listed = await listRegisteredLibraries(home);
    expect(listed.libraries.find((item) => item.id === b.library.id)).toMatchObject({
      exists: false,
      hasConfig: false,
    });

    const afterRemove = await removeRegisteredLibrary(b.library.id, home);
    expect(afterRemove.libraries.map((item) => item.id)).toEqual([a.library.id]);
    expect(afterRemove.lastActiveLibraryId).toBe(a.library.id);
    expect(await readFile(join(rootA, "fafa.config.yaml"), "utf8")).toContain("version: 1");
  });

  it("rejects registering a non-existent path", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-lib-home-"));
    const missing = join(home, "does-not-exist");
    await mkdir(home, { recursive: true });
    await expect(registerLibrary({ root: missing }, home)).rejects.toThrow(
      "Library directory does not exist",
    );
  });
});
