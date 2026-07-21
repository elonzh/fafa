import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, relative, resolve, sep } from "node:path";
import {
  createContentDiscoveryFilter,
  isInsideContentDirectories,
  resolveInsideProject,
  type LoadedProject,
} from "@fafa/config";
import { FaFaError } from "@fafa/domain";
import type { ContentDocument, SourceDocument } from "../shared.js";

const MAX_MARKDOWN_BYTES = 5 * 1024 * 1024;

function revision(markdown: string): string {
  return createHash("sha256").update(markdown).digest("hex");
}

function portablePath(project: LoadedProject, path: string): string {
  return relative(project.root, path).split(sep).join("/");
}

async function resolveDocumentPath(project: LoadedProject, input: string): Promise<string> {
  const path = resolveInsideProject(project.root, input);
  if (!isInsideContentDirectories(project, path)) {
    throw new FaFaError("CONFIG_INVALID", `Markdown document is outside contentDirs: ${input}`);
  }
  if (extname(path).toLowerCase() !== ".md") {
    throw new FaFaError("ARTICLE_NOT_FOUND", `Markdown document must use .md: ${input}`);
  }
  try {
    const file = await stat(path);
    if (!file.isFile()) throw new FaFaError("ARTICLE_NOT_FOUND", `Markdown document is not a file: ${input}`);
    if (file.size > MAX_MARKDOWN_BYTES) {
      throw new FaFaError(
        "CONFIG_INVALID",
        `Markdown document exceeds ${MAX_MARKDOWN_BYTES} bytes: ${input}`,
      );
    }
  } catch (error) {
    if (error instanceof FaFaError) throw error;
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new FaFaError("ARTICLE_NOT_FOUND", `Markdown document does not exist: ${input}`);
    }
    throw error;
  }
  return path;
}

export async function listContentDocuments(
  project: LoadedProject,
  publishablePaths: ReadonlySet<string>,
): Promise<ContentDocument[]> {
  const documents: ContentDocument[] = [];
  const filter = await createContentDiscoveryFilter(project.root);

  async function walk(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    await Promise.all(
      entries.map(async (entry) => {
        const path = resolve(directory, entry.name);
        const inputPath = portablePath(project, path);
        if (entry.isDirectory()) {
          if (!filter.ignores(inputPath, true)) await walk(path);
          return;
        }
        if (!entry.isFile() || extname(entry.name).toLowerCase() !== ".md") return;
        if (filter.ignores(inputPath)) return;
        documents.push({
          path: inputPath,
          name: basename(entry.name, extname(entry.name)),
          publishable: publishablePaths.has(inputPath),
        });
      }),
    );
  }

  await Promise.all(project.contentRoots.map((contentRoot) => walk(contentRoot)));
  return documents.sort((left, right) => left.path.localeCompare(right.path));
}

export async function readContentDocument(project: LoadedProject, input: string): Promise<SourceDocument> {
  const path = await resolveDocumentPath(project, input);
  const markdown = await readFile(path, "utf8");
  return { path: portablePath(project, path), markdown, revision: revision(markdown) };
}

export async function saveContentDocument(
  project: LoadedProject,
  input: string,
  markdown: string,
  expectedRevision: string,
): Promise<SourceDocument> {
  if (Buffer.byteLength(markdown, "utf8") > MAX_MARKDOWN_BYTES) {
    throw new FaFaError("CONFIG_INVALID", `Markdown document exceeds ${MAX_MARKDOWN_BYTES} bytes: ${input}`);
  }
  const path = await resolveDocumentPath(project, input);
  const current = await readFile(path, "utf8");
  if (revision(current) !== expectedRevision) {
    throw new FaFaError("STALE_BUILD", `Markdown document changed on disk; reload before saving: ${input}`);
  }
  const mode = (await stat(path)).mode & 0o777;
  await mkdir(dirname(path), { recursive: true });
  const temporaryPath = `${path}.${process.pid}.tmp`;
  await writeFile(temporaryPath, markdown, { mode });
  await rename(temporaryPath, path);
  return { path: portablePath(project, path), markdown, revision: revision(markdown) };
}
