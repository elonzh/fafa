import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadProject, type LoadedProject } from "@fafa/config";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ContentWatchFactory, watchContentProject } from "./content-watcher.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

async function fixture(): Promise<{ root: string; project: LoadedProject }> {
  const root = await mkdtemp(join(tmpdir(), "fafa-content-watcher-"));
  temporaryDirectories.push(root);
  await mkdir(join(root, "articles"), { recursive: true });
  await mkdir(join(root, "notes"), { recursive: true });
  await writeFile(join(root, "fafa.config.yaml"), "version: 1\ncontentDirs:\n  - articles\n  - notes\n");
  return { root, project: await loadProject(root) };
}

describe("content project watcher", () => {
  it("watches all roots, filters ignored events, reloads gitignore, and closes", async () => {
    const { project, root } = await fixture();
    await writeFile(join(root, ".gitignore"), "articles/ignored.md\n");
    const listeners = new Map<string, Parameters<ContentWatchFactory>[2]>();
    const closed: string[] = [];
    const onChange = vi.fn();
    const watchFactory: ContentWatchFactory = (path, _options, listener) => {
      listeners.set(path, listener);
      return { close: () => closed.push(path) };
    };

    const watcher = await watchContentProject(project, onChange, watchFactory);
    expect([...listeners.keys()]).toEqual([root, join(root, "articles"), join(root, "notes")]);

    listeners.get(join(root, "articles"))?.("change", "ignored.md");
    expect(onChange).not.toHaveBeenCalled();
    listeners.get(join(root, "articles"))?.("change", "visible.md");
    expect(onChange).toHaveBeenCalledTimes(1);

    await writeFile(join(root, ".gitignore"), "articles/new-ignore.md\n");
    listeners.get(root)?.("change", ".gitignore");
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
    listeners.get(join(root, "articles"))?.("change", "new-ignore.md");
    expect(onChange).toHaveBeenCalledTimes(2);

    watcher.close();
    expect(closed).toEqual([root, join(root, "articles"), join(root, "notes")]);
  });
});
