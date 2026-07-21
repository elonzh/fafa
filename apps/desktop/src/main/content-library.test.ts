import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadProject } from "@fafa/config";
import { afterEach, describe, expect, it } from "vitest";
import { listContentDocuments, readContentDocument, saveContentDocument } from "./content-library.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

async function fixture(): Promise<{
  root: string;
  project: Awaited<ReturnType<typeof loadProject>>;
}> {
  const root = await mkdtemp(join(tmpdir(), "fafa-content-library-"));
  temporaryDirectories.push(root);
  await mkdir(join(root, "articles", ".hidden"), { recursive: true });
  await mkdir(join(root, "notes"), { recursive: true });
  await writeFile(join(root, "fafa.config.yaml"), "version: 1\ncontentDirs:\n  - articles\n  - notes\n");
  await writeFile(join(root, "articles", "hello.md"), "# Hello\n");
  await writeFile(join(root, "notes", "follow.md"), "欢迎关注。 ^follow\n");
  await writeFile(join(root, "articles", ".hidden", "ignored.md"), "# Ignored\n");
  const project = await loadProject(root);
  return { root, project };
}

describe("content library", () => {
  it("lists publishable articles and shared Markdown documents as portable paths", async () => {
    const { project } = await fixture();

    const documents = await listContentDocuments(project, new Set(["articles/hello.md"]));

    expect(documents).toEqual([
      { path: "articles/hello.md", name: "hello", publishable: true },
      { path: "notes/follow.md", name: "follow", publishable: false },
    ]);
  });

  it("honors gitignore for listing without blocking explicit reads", async () => {
    const { project, root } = await fixture();
    await writeFile(join(root, "notes", "private.md"), "# Private\n");
    await writeFile(join(root, ".gitignore"), "notes/private.md\n");

    const documents = await listContentDocuments(project, new Set(["articles/hello.md"]));

    expect(documents.map(({ path }) => path)).toEqual(["articles/hello.md", "notes/follow.md"]);
    await expect(readContentDocument(project, "notes/private.md")).resolves.toMatchObject({
      path: "notes/private.md",
    });
  });

  it("reads and atomically saves Markdown using an optimistic revision", async () => {
    const { project, root } = await fixture();
    const source = await readContentDocument(project, "articles/hello.md");

    const saved = await saveContentDocument(project, source.path, "# Updated\n", source.revision);

    expect(saved.markdown).toBe("# Updated\n");
    expect(saved.revision).not.toBe(source.revision);
    expect(await readFile(join(root, "articles", "hello.md"), "utf8")).toBe("# Updated\n");
  });

  it("rejects traversal and refuses to overwrite external edits", async () => {
    const { project, root } = await fixture();
    const source = await readContentDocument(project, "articles/hello.md");
    await writeFile(join(root, "articles", "hello.md"), "# External edit\n");

    await expect(
      saveContentDocument(project, source.path, "# My edit\n", source.revision),
    ).rejects.toMatchObject({ code: "STALE_BUILD" });
    await expect(readContentDocument(project, "../outside.md")).rejects.toMatchObject({
      code: "CONFIG_INVALID",
    });
  });
});
