import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CliFaFaBackend, type CliRunner } from "../backend.ts";

const execFileAsync = promisify(execFile);
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const cliBinPath = join(repoRoot, "apps/cli/dist/bin.js");

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const realNodeCliRunner: CliRunner = async (_executable, args, options) => {
  try {
    const result = await execFileAsync(process.execPath, [cliBinPath, ...args], {
      env: options.env,
      cwd: options.cwd,
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
    });
    return { stdout: result.stdout ?? "", stderr: result.stderr ?? "", exitCode: 0 };
  } catch (error) {
    const execError = error as { stdout?: string; stderr?: string; code?: number };
    return {
      stdout: execError.stdout ?? "",
      stderr: execError.stderr ?? "",
      exitCode: typeof execError.code === "number" ? execError.code : 1,
    };
  }
};

describe("CliFaFaBackend", () => {
  let tempRoot: string;
  let homeDir: string;
  let vaultDir: string;

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), "fafa-orca-cli-backend-"));
    homeDir = join(tempRoot, "home");
    vaultDir = join(tempRoot, "vault");
    await mkdir(join(vaultDir, "articles", "demo"), { recursive: true });
    await writeFile(join(vaultDir, "articles", "demo", "cover.png"), PNG_1X1);
    await writeFile(
      join(vaultDir, "articles", "demo", "index.md"),
      [
        "---",
        'title: "CLI Backend Article"',
        'author: "FaFa"',
        'cover: "./cover.png"',
        "---",
        "",
        "Rendered via **fafa CLI**.",
        "",
        "![Cover](./cover.png)",
      ].join("\n"),
      "utf8",
    );
  });

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  it("executes init, readProject, check, preview, style updates, export, and account management through real fafa CLI", async () => {
    const backend = new CliFaFaBackend("fafa", realNodeCliRunner);

    await backend.initProject(vaultDir);
    const project = await backend.readProject(vaultDir, homeDir);
    expect(project.theme).toBe("default");
    expect(project.articles.map((article) => article.path)).toEqual(["articles/demo/index.md"]);

    const presets = await backend.listPresets("en", homeDir);
    expect(presets.themes.some((item) => item.id === "default")).toBe(true);
    expect(presets.codeThemes.length).toBeGreaterThan(0);
    expect(presets.imageCaptions.some((item) => item.id === "none")).toBe(true);

    await backend.setProjectDefaults({
      root: vaultDir,
      home: homeDir,
      theme: "elegant",
      codeTheme: "github-dark",
      imageCaption: "alt-first",
      locale: "en",
    });
    const updatedProject = await backend.readProject(vaultDir, homeDir);
    expect(updatedProject.theme).toBe("elegant");
    expect(updatedProject.codeTheme).toBe("github-dark");
    expect(updatedProject.imageCaption).toBe("alt-first");

    const check = await backend.checkArticle(vaultDir, homeDir, "articles/demo/index.md");
    expect(check.ok).toBe(true);
    expect(check.errorCount).toBe(0);

    const preview = await backend.setArticleOption({
      root: vaultDir,
      home: homeDir,
      articlePath: "articles/demo/index.md",
      field: "theme",
      value: "default",
      locale: "en",
    });
    expect(preview.theme.reference).toBe("default");
    expect(preview.previewHtml).toContain("Rendered via");
    expect(preview.previewHtml).toContain("data:image/png;base64,");

    const exported = await backend.exportArticle({
      root: vaultDir,
      home: homeDir,
      articlePath: "articles/demo/index.md",
      format: "html",
      appearance: "night",
    });
    expect(exported.status).toBe("exported");
    expect(exported.outputPath).toBeTruthy();
    const html = await readFile(exported.outputPath ?? "", "utf8");
    expect(html).toContain("Rendered via");

    await backend.upsertAccount({
      home: homeDir,
      id: "cli-test",
      name: "CLI Test Account",
      appId: "wx-cli-123",
      appSecret: "secret-abc",
      test: true,
      locale: "en",
    });
    const accounts = await backend.listAccounts(homeDir);
    expect(accounts.items.map((item) => item.id)).toEqual(["cli-test"]);

    await backend.removeAccount(homeDir, "cli-test");
    expect((await backend.listAccounts(homeDir)).items).toHaveLength(0);
  }, 20_000);

  it("refuses stale buildHash before calling real draft push", async () => {
    const calls: string[][] = [];
    const mockRunner: CliRunner = async (_executable, args) => {
      calls.push(args);
      if (args.includes("list") && args.includes("account")) {
        return {
          exitCode: 0,
          stderr: "",
          stdout: JSON.stringify({
            ok: true,
            data: { defaultAccount: "main", accounts: [{ id: "main", name: "Main" }] },
          }),
        };
      }
      if (args.includes("--dry-run")) {
        return {
          exitCode: 0,
          stderr: "",
          stdout: JSON.stringify({
            ok: true,
            data: {
              articleId: "demo",
              accountId: "main",
              buildHash: "fresh-hash-1234",
              action: "create",
              uploads: 1,
              reusedUploads: 0,
              diagnostics: [],
            },
          }),
        };
      }
      return { exitCode: 0, stderr: "", stdout: JSON.stringify({ ok: true, data: {} }) };
    };

    const backend = new CliFaFaBackend("fafa", mockRunner);
    await expect(
      backend.pushDraft({
        root: vaultDir,
        home: homeDir,
        articlePath: "articles/demo/index.md",
        accountId: "main",
        expectedBuildHash: "stale-hash-0000",
      }),
    ).rejects.toMatchObject({ code: "STALE_BUILD" });
    expect(calls.some((entry) => entry.includes("push") && !entry.includes("--dry-run"))).toBe(false);
  });
});
