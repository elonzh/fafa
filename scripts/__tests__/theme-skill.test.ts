import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const prepareScript = join(
  repositoryRoot,
  "skills",
  "creating-fafa-themes",
  "scripts",
  "prepare-validation-project.mjs",
);
const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { force: true, recursive: true })));
});

async function createTemporaryRoot(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  temporaryRoots.push(root);
  return root;
}

async function runPrepare(out: string, theme: string) {
  return execFileAsync(process.execPath, [prepareScript, "--out", out, "--theme", theme], {
    encoding: "utf8",
  });
}

describe("creating-fafa-themes validation project", () => {
  it("creates a complete project for a built-in theme", async () => {
    const parent = await createTemporaryRoot("fafa-theme-skill-preset-");
    const out = join(parent, "review");

    const result = await runPrepare(out, "official");
    const report = JSON.parse(result.stdout);

    expect(result.stderr).toBe("");
    expect(report).toEqual({
      article: join(out, "content", "theme-validation.md"),
      root: out,
      source: "preset",
      theme: "official",
    });
    await expect(readFile(join(out, "fafa.config.yaml"), "utf8")).resolves.toBe(
      [
        "version: 1",
        "contentDirs:",
        "  - content",
        "defaults:",
        "  theme: official",
        "  codeTheme: github-light",
        "  imageCaption: alt-first",
        "",
      ].join("\n"),
    );
    await expect(readFile(join(out, "content", "theme-validation.md"), "utf8")).resolves.toContain(
      "## 长标题与正文节奏",
    );
    await expect(readFile(join(out, "content", "assets", "theme-validation.svg"), "utf8")).resolves.toContain(
      "<svg",
    );
  });

  it("copies a project theme into the isolated review project", async () => {
    const parent = await createTemporaryRoot("fafa-theme-skill-file-");
    const out = join(parent, "review");
    const sourceTheme = join(parent, "candidate.css");
    await writeFile(sourceTheme, ".fafa-article { color: #123456; }\n");

    const result = await runPrepare(out, sourceTheme);
    const report = JSON.parse(result.stdout);

    expect(report).toEqual({
      article: join(out, "content", "theme-validation.md"),
      root: out,
      source: "file",
      theme: "themes/candidate.css",
    });
    await expect(readFile(join(out, "themes", "candidate.css"), "utf8")).resolves.toBe(
      ".fafa-article { color: #123456; }\n",
    );
    await expect(readFile(join(out, "fafa.config.yaml"), "utf8")).resolves.toContain(
      "  theme: themes/candidate.css",
    );
  });

  it("refuses to overwrite a non-empty output directory", async () => {
    const out = await createTemporaryRoot("fafa-theme-skill-nonempty-");
    const sentinel = join(out, "keep.txt");
    await writeFile(sentinel, "keep");

    await expect(runPrepare(out, "official")).rejects.toMatchObject({
      stderr: expect.stringContaining("目标目录必须为空"),
    });
    await expect(readFile(sentinel, "utf8")).resolves.toBe("keep");
  });

  it.each([
    ["missing CSS path", "missing.css", "主题 CSS 不存在"],
    ["non-CSS file", "candidate.txt", "主题必须是小写预置 ID 或 CSS 文件"],
    ["invalid preset id", undefined, "主题必须是小写预置 ID 或 CSS 文件"],
  ])("rejects an invalid theme input: %s", async (_name, filename, message) => {
    const parent = await createTemporaryRoot("fafa-theme-skill-invalid-");
    const out = join(parent, "review");
    const theme = filename ? join(parent, filename) : "Official Theme";
    if (filename === "candidate.txt") await writeFile(theme, "not css");

    await expect(runPrepare(out, theme)).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining(message),
    });
  });
});
