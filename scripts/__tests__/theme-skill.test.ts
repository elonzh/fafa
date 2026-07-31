import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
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
const matrixScript = join(
  repositoryRoot,
  "skills",
  "creating-fafa-themes",
  "scripts",
  "render-theme-matrix.mjs",
);
const themeSkill = join(repositoryRoot, "skills", "creating-fafa-themes", "SKILL.md");
const themeContract = join(
  repositoryRoot,
  "skills",
  "creating-fafa-themes",
  "references",
  "theme-contract.md",
);
const agentInstructions = join(repositoryRoot, "AGENTS.md");
const temporaryRoots: string[] = [];

interface ThemeMatrixModule {
  createReviewDocument(previewHtml: string, appearance: "day" | "night"): string;
  parseArguments(argv: string[]): {
    browserPath?: string;
    fafa: string;
    out: string;
  };
  screenshotFilename(theme: string, appearance: "day" | "night", width: 390 | 760): string;
}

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

async function importThemeMatrix(): Promise<ThemeMatrixModule> {
  return import(pathToFileURL(matrixScript).href) as Promise<ThemeMatrixModule>;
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

describe("creating-fafa-themes matrix review", () => {
  it("documents four-quadrant review and full preset coverage for shared theme changes", async () => {
    const [skill, contract, agents] = await Promise.all([
      readFile(themeSkill, "utf8"),
      readFile(themeContract, "utf8"),
      readFile(agentInstructions, "utf8"),
    ]);

    for (const document of [skill, contract, agents]) {
      expect(document).toContain("日间/夜间");
      expect(document).toContain("390px/760px");
    }
    expect(skill).toContain("render-theme-matrix.mjs");
    expect(skill).toContain("实际查看");
    expect(contract).toContain("base.css");
    expect(contract).toContain("全部内置主题");
    expect(agents).toContain("修改 `base.css`");
    expect(agents).toContain("全部内置主题");
  });

  it("creates stable screenshot names and isolates day/night changes to the review shell", async () => {
    const { createReviewDocument, screenshotFilename } = await importThemeMatrix();
    const source =
      '<!doctype html><html><head></head><body><main class="shell"><section class="fafa-article" style="color:#112233">正文</section></main></body></html>';

    expect(screenshotFilename("official", "night", 390)).toBe("official-night-390.png");
    expect(screenshotFilename("warm", "day", 760)).toBe("warm-day-760.png");

    const night = createReviewDocument(source, "night");
    const nightStyle = night.match(/<style data-fafa-theme-review>([\s\S]*?)<\/style>/u)?.[1];
    expect(nightStyle).toMatch(/html,body\{[^}]*background:#111827;[^}]*color-scheme:dark/u);
    expect(nightStyle).toMatch(/\.shell\{[^}]*background:#191919/u);
    expect(nightStyle).not.toMatch(/\.fafa-|filter\s*:/u);
    expect(night).toContain('class="fafa-article" style="color:#112233"');

    const day = createReviewDocument(source, "day");
    const dayStyle = day.match(/<style data-fafa-theme-review>([\s\S]*?)<\/style>/u)?.[1];
    expect(dayStyle).toMatch(/html,body\{[^}]*background:#fff;[^}]*color-scheme:light/u);
    expect(dayStyle).toMatch(/\.shell\{[^}]*background:#fff/u);
  });

  it("accepts only the documented matrix arguments", async () => {
    const { parseArguments } = await importThemeMatrix();
    const parent = await createTemporaryRoot("fafa-theme-matrix-arguments-");
    const output = join(parent, "review");
    const browserPath = join(parent, "chrome");
    const fafa = join(parent, "fafa.js");

    expect(parseArguments(["--out", output, "--fafa", fafa, "--browser-path", browserPath])).toEqual({
      browserPath,
      fafa,
      out: output,
    });
    expect(() => parseArguments(["--out", output, "--width", "480"])).toThrow("未知参数");
    expect(() => parseArguments(["--out", output, "--out", output])).toThrow("参数不能重复");
  });

  it("refuses to overwrite a non-empty matrix output directory", async () => {
    const out = await createTemporaryRoot("fafa-theme-matrix-nonempty-");
    const sentinel = join(out, "keep.txt");
    await writeFile(sentinel, "keep");

    await expect(
      execFileAsync(process.execPath, [matrixScript, "--out", out], { encoding: "utf8" }),
    ).rejects.toMatchObject({
      stderr: expect.stringContaining("目标目录必须为空"),
    });
    await expect(readFile(sentinel, "utf8")).resolves.toBe("keep");
  });
});
