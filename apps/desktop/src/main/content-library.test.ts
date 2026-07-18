import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProject } from "@fafa/config";
import { afterEach, describe, expect, it } from "vitest";
import { listContentDocuments, readContentDocument, saveContentDocument } from "./content-library.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

async function fixture(): Promise<{
  root: string;
  project: Awaited<ReturnType<typeof createProject>>;
}> {
  const root = await mkdtemp(join(tmpdir(), "fafa-content-library-"));
  temporaryDirectories.push(root);
  const project = await createProject(root);
  await mkdir(join(root, "content", "articles"), { recursive: true });
  await mkdir(join(root, "content", "shared"), { recursive: true });
  await mkdir(join(root, "content", ".hidden"), { recursive: true });
  await writeFile(join(root, "content", "articles", "hello.md"), "# Hello\n");
  await writeFile(join(root, "content", "shared", "follow.md"), "欢迎关注。 ^follow\n");
  await writeFile(join(root, "content", ".hidden", "ignored.md"), "# Ignored\n");
  return { root, project };
}

describe("content library", () => {
  it("lists publishable articles and shared Markdown documents as portable paths", async () => {
    const { project } = await fixture();

    const documents = await listContentDocuments(project, new Set(["content/articles/hello.md"]));

    expect(documents).toEqual([
      { path: "content/articles/hello.md", name: "hello", publishable: true },
      { path: "content/shared/follow.md", name: "follow", publishable: false },
    ]);
  });

  it("reads and atomically saves Markdown using an optimistic revision", async () => {
    const { project, root } = await fixture();
    const source = await readContentDocument(project, "content/articles/hello.md");

    const saved = await saveContentDocument(project, source.path, "# Updated\n", source.revision);

    expect(saved.markdown).toBe("# Updated\n");
    expect(saved.revision).not.toBe(source.revision);
    expect(await readFile(join(root, "content", "articles", "hello.md"), "utf8")).toBe("# Updated\n");
  });

  it("rejects traversal and refuses to overwrite external edits", async () => {
    const { project, root } = await fixture();
    const source = await readContentDocument(project, "content/articles/hello.md");
    await writeFile(join(root, "content", "articles", "hello.md"), "# External edit\n");

    await expect(
      saveContentDocument(project, source.path, "# My edit\n", source.revision),
    ).rejects.toMatchObject({ code: "STALE_BUILD" });
    await expect(readContentDocument(project, "../outside.md")).rejects.toMatchObject({
      code: "CONFIG_INVALID",
    });
  });
});
