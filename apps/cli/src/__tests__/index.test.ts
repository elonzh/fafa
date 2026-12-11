import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FaFaError } from "@fafa/domain";
import { afterEach, describe, expect, it } from "vitest";
import { type CliIo, createCli, runCli } from "../index.js";
import { exitCode } from "../io.js";
import cliManifest from "../../package.json" with { type: "json" };

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lPccvwAAAABJRU5ErkJggg==",
  "base64",
);
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

function capture(stdin = ""): { io: CliIo; stdout: string[]; stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    io: {
      stdout: (message) => stdout.push(message),
      stderr: (message) => stderr.push(message),
      readStdin: async () => stdin,
    },
  };
}

async function projectFixture(): Promise<{ root: string }> {
  const root = await mkdtemp(join(tmpdir(), "fafa-cli-"));
  temporaryDirectories.push(root);
  const init = capture();
  expect(await runCli([process.execPath, "fafa", "--json", "init", root], init.io)).toBe(0);
  expect(JSON.parse(init.stdout.join(""))).toMatchObject({ ok: true, command: "init" });
  expect(await readFile(join(root, "fafa.config.yaml"), "utf8")).not.toContain("contentDir");

  const contentRoot = join(root, "content");
  const sourcePath = join(contentRoot, "hello.md");
  await mkdir(join(contentRoot, "hello"), { recursive: true });
  await writeFile(join(contentRoot, "hello", "cover.png"), TINY_PNG);
  await writeFile(
    sourcePath,
    "---\nid: hello\ntitle: Hello\ncomments:\n  open: false\n  fansOnly: false\n---\n# Hello\n\n![cover](hello/cover.png)\n",
  );
  return { root };
}

describe("fafa CLI", () => {
  it("distinguishes missing browser configuration from export runtime failures", () => {
    expect(exitCode(new FaFaError("BROWSER_NOT_FOUND", "missing"))).toBe(2);
    expect(exitCode(new FaFaError("BROWSER_INSTALL_FAILED", "install failed"))).toBe(1);
    expect(exitCode(new FaFaError("EXPORT_FAILED", "export failed"))).toBe(1);
  });

  it("reports the version from its package manifest", () => {
    expect(createCli(capture().io).version()).toBe(cliManifest.version);
  });

  it("exits cleanly on --json --version without appending a failure JSON object and rejects non-integer --limit", async () => {
    const versionOut = capture();
    const versionCode = await runCli([process.execPath, "fafa", "--json", "--version"], versionOut.io);
    expect(versionCode).toBe(0);
    expect(versionOut.stdout.join("").trim()).toBe(cliManifest.version);
    expect(versionOut.stdout.join("")).not.toContain('"ok":false');

    const { root } = await projectFixture();
    const badLimit = capture();
    const badLimitCode = await runCli(
      [process.execPath, "fafa", "--project", root, "--json", "operations", "--limit", "10abc"],
      badLimit.io,
    );
    expect(badLimitCode).toBe(2);
    expect(JSON.parse(badLimit.stdout.join(""))).toMatchObject({
      ok: false,
      error: { code: "CONFIG_INVALID" },
    });
  });

  it("lists publishable Markdown from multiple recursive content roots", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-cli-multi-root-"));
    temporaryDirectories.push(root);
    await mkdir(join(root, "articles", "nested"), { recursive: true });
    await mkdir(join(root, "notes"), { recursive: true });
    await writeFile(join(root, "fafa.config.yaml"), "version: 1\ncontentDirs:\n  - articles\n  - notes\n");
    await writeFile(join(root, "articles", "nested", "a.md"), "---\ntitle: A\n---\n");
    await writeFile(join(root, "notes", "b.md"), "---\ntitle: B\n---\n");
    const command = capture();

    expect(
      await runCli([process.execPath, "fafa", "--project", root, "--json", "articles"], command.io),
    ).toBe(0);
    expect(
      JSON.parse(command.stdout.join("")).data.articles.map(({ path }: { path: string }) => path),
    ).toEqual(["articles/nested/a.md", "notes/b.md"]);
  });

  it("lists all built-in themes, code themes, image caption modes, and config fields via `fafa options`", async () => {
    const jsonRun = capture();
    expect(await runCli([process.execPath, "fafa", "--json", "options"], jsonRun.io)).toBe(0);

    const listed = JSON.parse(jsonRun.stdout.join(""));
    expect(listed).toMatchObject({
      ok: true,
      command: "options",
      data: {
        codeThemes: expect.arrayContaining([expect.objectContaining({ id: "github-light" })]),
        imageCaptions: expect.arrayContaining([expect.objectContaining({ id: "title-first" })]),
        export: {
          formats: ["html", "pdf", "png"],
          appearances: ["day", "night"],
        },
        fields: {
          projectConfig: {
            file: "fafa.config.yaml",
            keys: {
              theme: "defaults.theme",
              codeTheme: "defaults.codeTheme",
              imageCaption: "defaults.imageCaption",
              author: "defaults.author",
            },
          },
          frontmatter: {
            keys: expect.arrayContaining(["title", "theme", "codeTheme", "imageCaption"]),
            forbidden: ["account", "accountId", "accounts"],
          },
        },
      },
    });
    expect(listed.data.themes.map(({ id }: { id: string }) => id)).toEqual([
      "default",
      "minimal",
      "warm",
      "tech",
      "elegant",
      "green",
      "official",
    ]);

    const plainRun = capture();
    expect(await runCli([process.execPath, "fafa", "--language", "zh-CN", "options"], plainRun.io)).toBe(0);
    const plainText = plainRun.stdout.join("");
    expect(plainText).toContain("official");
    expect(plainText).toContain("github-light");
    expect(plainText).toContain("title-first");
    expect(plainText).toContain("fafa.config.yaml");
  });

  it("renders a project-local CSS theme file configured directly in fafa.config.yaml", async () => {
    const { root } = await projectFixture();
    await mkdir(join(root, "themes"));
    await writeFile(
      join(root, "themes", "brand.css"),
      ".fafa-heading-1 { color: #7c3aed; border-bottom: 3px solid #7c3aed; }\n",
    );
    await writeFile(
      join(root, "fafa.config.yaml"),
      "version: 1\ncontentDirs:\n  - content\ndefaults:\n  theme: themes/brand.css\n  codeTheme: nord\n  imageCaption: alt-only\n",
    );
    const render = capture();
    const output = join(root, "preview.html");
    const renderCode = await runCli(
      [process.execPath, "fafa", "--project", root, "render", "content/hello.md", "--out", output],
      render.io,
    );

    expect(renderCode).toBe(0);
    expect(await readFile(output, "utf8")).toContain("border-bottom: 3px solid #7c3aed");
    expect(await readFile(output, "utf8")).not.toContain("fafa-heading-1");
  });

  it("localizes human output and stable options metadata in English and Chinese", async () => {
    const english = capture();
    expect(
      await runCli([process.execPath, "fafa", "--language", "en", "--json", "options"], english.io),
    ).toBe(0);
    expect(JSON.parse(english.stdout.join(""))).toMatchObject({
      data: {
        imageCaptions: expect.arrayContaining([
          expect.objectContaining({ id: "filename", name: "Filename" }),
        ]),
      },
    });

    const chinese = capture();
    expect(
      await runCli([process.execPath, "fafa", "--language", "zh-CN", "--json", "options"], chinese.io),
    ).toBe(0);
    expect(JSON.parse(chinese.stdout.join(""))).toMatchObject({
      data: {
        imageCaptions: expect.arrayContaining([expect.objectContaining({ id: "filename", name: "文件名" })]),
      },
    });

    const help = capture();
    expect(await runCli([process.execPath, "fafa", "--language", "zh-CN", "--help"], help.io)).toBe(0);
    expect(help.stdout.join("")).toContain("FaFa 本地优先内容渲染与平台草稿投递工具");
    expect(help.stdout.join("")).toContain("创建 FaFa 项目");
    expect(help.stdout.join("")).toContain("options");
    expect(help.stdout.join("")).not.toContain("code-theme");
    expect(help.stdout.join("")).not.toContain("image-caption");
  });

  it.each([
    ["en", "existing note identity and asset base for stdin"],
    ["zh-CN", "标准输入对应的现有笔记身份与素材基准路径"],
  ])("localizes the export stdin source path option in %s", async (locale, description) => {
    const command = capture();
    const code = await runCli(
      [process.execPath, "fafa", "--language", locale, "export", "--help"],
      command.io,
    );

    expect(code).toBe(0);
    expect(command.stdout.join("")).toContain("--source-path <path>");
    expect(command.stdout.join("")).toContain(description);
  });

  it("rejects unsupported explicit interface languages", async () => {
    const command = capture();
    expect(
      await runCli([process.execPath, "fafa", "--language", "fr", "--json", "articles"], command.io),
    ).toBe(2);
    expect(JSON.parse(command.stdout.join(""))).toMatchObject({
      ok: false,
      error: { code: "CONFIG_INVALID", exitCode: 2 },
    });
  });

  it("does not expose separate theme/code-theme/image-caption setter commands", async () => {
    for (const removed of ["theme", "code-theme", "image-caption"]) {
      const command = capture();
      const code = await runCli([process.execPath, "fafa", "--json", removed], command.io);
      expect(code).toBe(2);
      expect(JSON.parse(command.stdout.join(""))).toMatchObject({
        ok: false,
        error: { code: "CLI_USAGE", exitCode: 2 },
      });
    }
  });

  it("checks and renders an article with stable JSON output", async () => {
    const { root } = await projectFixture();
    const check = capture();
    const checkCode = await runCli(
      [process.execPath, "fafa", "--project", root, "--json", "check", "content/hello.md"],
      check.io,
    );
    const checked = JSON.parse(check.stdout.join(""));

    const render = capture();
    const renderCode = await runCli(
      [process.execPath, "fafa", "--project", root, "--json", "render", "content/hello.md"],
      render.io,
    );
    const rendered = JSON.parse(render.stdout.join(""));

    expect(checkCode).toBe(0);
    expect(checked).toMatchObject({ ok: true, command: "check", data: { articleId: "hello" } });
    expect(renderCode).toBe(0);
    expect(rendered).toMatchObject({ ok: true, command: "render", data: { articleId: "hello" } });
    expect(rendered.data.output).toContain(".fafa/previews/hello.html");

    const home = join(root, ".home");
    process.env.FAFA_TEST_CLI_SECRET = "test-secret";
    const addAccount = capture();
    try {
      expect(
        await runCli(
          [
            process.execPath,
            "fafa",
            "--home",
            home,
            "--json",
            "account",
            "add",
            "--id",
            "main",
            "--name",
            "Main",
            "--app-id",
            "wx-cli-test",
            "--app-secret-env",
            "FAFA_TEST_CLI_SECRET",
            "--test",
          ],
          addAccount.io,
        ),
      ).toBe(0);
    } finally {
      delete process.env.FAFA_TEST_CLI_SECRET;
    }

    const dryRun = capture();
    const dryRunCode = await runCli(
      [
        process.execPath,
        "fafa",
        "--project",
        root,
        "--home",
        home,
        "--json",
        "draft",
        "push",
        "content/hello.md",
        "--account",
        "main",
        "--dry-run",
      ],
      dryRun.io,
    );
    expect(dryRunCode).toBe(0);
    const dryRunResult = JSON.parse(dryRun.stdout.join(""));
    expect(dryRunResult).toMatchObject({
      ok: true,
      command: "draft.push.dry-run",
      data: { action: "create", appId: "wx-cli-test", buildHash: expect.any(String) },
    });

    // Real push without confirmation hash in non-interactive/JSON mode must fail before any remote call
    const unconfirmed = capture();
    const unconfirmedCode = await runCli(
      [
        process.execPath,
        "fafa",
        "--project",
        root,
        "--home",
        home,
        "--json",
        "draft",
        "push",
        "content/hello.md",
        "--account",
        "main",
      ],
      unconfirmed.io,
    );
    expect(unconfirmedCode).toBe(3);
    expect(JSON.parse(unconfirmed.stdout.join(""))).toMatchObject({
      ok: false,
      error: { code: "CHECK_FAILED" },
    });

    // Stale confirm hash must fail with STALE_BUILD before any remote call
    const staleConfirm = capture();
    const staleCode = await runCli(
      [
        process.execPath,
        "fafa",
        "--project",
        root,
        "--home",
        home,
        "--json",
        "draft",
        "push",
        "content/hello.md",
        "--account",
        "main",
        "--confirm-hash",
        "stale-hash-value",
      ],
      staleConfirm.io,
    );
    expect(staleCode).toBe(3);
    expect(JSON.parse(staleConfirm.stdout.join(""))).toMatchObject({
      ok: false,
      error: { code: "STALE_BUILD" },
    });
  });

  it("exports HTML to the project state directory with stable JSON output", async () => {
    const { root } = await projectFixture();
    const command = capture();
    const code = await runCli(
      [
        process.execPath,
        "fafa",
        "--project",
        root,
        "--json",
        "export",
        "content/hello.md",
        "--format",
        "html",
      ],
      command.io,
    );

    expect(code).toBe(0);
    const result = JSON.parse(command.stdout.join(""));
    expect(result).toMatchObject({
      ok: true,
      command: "export",
      data: {
        format: "html",
        output: join(root, ".fafa", "exports", "hello.html"),
        buildHash: expect.any(String),
      },
    });
    expect(await readFile(result.data.output, "utf8")).toContain("<!doctype html>");
  });

  it("exports an explicit night document with a distinct default filename", async () => {
    const { root } = await projectFixture();
    const command = capture();
    const code = await runCli(
      [
        process.execPath,
        "fafa",
        "--project",
        root,
        "--json",
        "export",
        "content/hello.md",
        "--format",
        "html",
        "--appearance",
        "night",
      ],
      command.io,
    );

    const output = join(root, ".fafa", "exports", "hello-night.html");
    expect(code).toBe(0);
    expect(JSON.parse(command.stdout.join(""))).toMatchObject({
      ok: true,
      command: "export",
      data: {
        format: "html",
        appearance: "night",
        output,
      },
    });
    expect(await readFile(output, "utf8")).toContain('data-fafa-appearance="night"');
  });

  it("uses the built article id for the default HTML output when it differs from the filename", async () => {
    const { root } = await projectFixture();
    await writeFile(
      join(root, "content", "source-name.md"),
      "---\nid: stable-article-id\ntitle: Stable article\n---\n# Stable article\n\n![cover](hello/cover.png)\n",
    );
    const command = capture();
    const code = await runCli(
      [process.execPath, "fafa", "--project", root, "--json", "export", "content/source-name.md"],
      command.io,
    );

    const output = join(root, ".fafa", "exports", "stable-article-id.html");
    expect(code).toBe(0);
    expect(JSON.parse(command.stdout.join(""))).toMatchObject({
      ok: true,
      command: "export",
      data: { format: "html", output, buildHash: expect.any(String) },
    });
    expect(await readFile(output, "utf8")).toContain("Stable article");
  });

  it("keeps distinct Unicode article ids in separate default export files", async () => {
    const { root } = await projectFixture();
    await writeFile(
      join(root, "content", "first.md"),
      "---\nid: 中文文章\ntitle: First article\n---\n# First\n\n![cover](hello/cover.png)\n",
    );
    await writeFile(
      join(root, "content", "second.md"),
      "---\nid: 另一篇文章\ntitle: Second article\n---\n# Second\n\n![cover](hello/cover.png)\n",
    );
    const first = capture();
    const second = capture();

    expect(
      await runCli(
        [process.execPath, "fafa", "--project", root, "--json", "export", "content/first.md"],
        first.io,
      ),
    ).toBe(0);
    expect(
      await runCli(
        [process.execPath, "fafa", "--project", root, "--json", "export", "content/second.md"],
        second.io,
      ),
    ).toBe(0);

    const firstOutput = join(root, ".fafa", "exports", "中文文章.html");
    const secondOutput = join(root, ".fafa", "exports", "另一篇文章.html");
    expect(JSON.parse(first.stdout.join("")).data.output).toBe(firstOutput);
    expect(JSON.parse(second.stdout.join("")).data.output).toBe(secondOutput);
    expect(await readFile(firstOutput, "utf8")).toContain("First article");
    expect(await readFile(secondOutput, "utf8")).toContain("Second article");
  });

  it("exports Markdown from stdin using the source note identity and relative asset base", async () => {
    const { root } = await projectFixture();
    const markdown =
      "---\nid: stdin-export\ntitle: Export from stdin\n---\n# Export from stdin\n\n![cover](hello/cover.png)\n";
    const command = capture(markdown);
    const code = await runCli(
      [
        process.execPath,
        "fafa",
        "--project",
        root,
        "--json",
        "export",
        "-",
        "--source-path",
        "content/hello.md",
      ],
      command.io,
    );

    const output = join(root, ".fafa", "exports", "stdin-export.html");
    expect(code).toBe(0);
    expect(JSON.parse(command.stdout.join(""))).toMatchObject({
      ok: true,
      command: "export",
      data: { format: "html", output, buildHash: expect.any(String) },
    });
    expect(await readFile(output, "utf8")).toContain("Export from stdin");
  });

  it("requires a source note identity when exporting Markdown from stdin", async () => {
    const { root } = await projectFixture();
    const command = capture("---\ntitle: Missing identity\n---\n# Missing identity\n");
    const code = await runCli(
      [process.execPath, "fafa", "--project", root, "--json", "export", "-"],
      command.io,
    );

    expect(code).toBe(2);
    expect(JSON.parse(command.stdout.join(""))).toMatchObject({
      ok: false,
      error: {
        code: "CONFIG_INVALID",
        message: expect.stringContaining("--source-path"),
        exitCode: 2,
      },
    });
  });

  it("forwards an explicit browser path for PDF export and writes the returned bytes", async () => {
    const { root } = await projectFixture();
    const output = join(root, "article.pdf");
    const command = capture();
    const code = await runCli(
      [
        process.execPath,
        "fafa",
        "--project",
        root,
        "--json",
        "export",
        "content/hello.md",
        "--format",
        "pdf",
        "--out",
        output,
        "--browser-path",
        "/browser",
      ],
      command.io,
      {
        exportArticle: async (service, article, options) => {
          expect(service.project.root).toBe(root);
          expect(article).toBe("content/hello.md");
          expect(options).toEqual({
            format: "pdf",
            appearance: "day",
            browserPath: "/browser",
          });
          return {
            articleId: "hello",
            format: "pdf",
            bytes: new TextEncoder().encode("%PDF-test"),
            mimeType: "application/pdf",
            extension: "pdf",
            buildHash: "pdf-build",
            browserSource: "explicit",
            appearance: "day",
          };
        },
      },
    );

    expect(code).toBe(0);
    expect(await readFile(output, "utf8")).toBe("%PDF-test");
    expect(JSON.parse(command.stdout.join(""))).toMatchObject({
      ok: true,
      command: "export",
      data: {
        format: "pdf",
        output,
        buildHash: "pdf-build",
        browserSource: "explicit",
        appearance: "day",
      },
    });
  });

  it("forwards a PNG width and writes to the default export path", async () => {
    const { root } = await projectFixture();
    const command = capture();
    const code = await runCli(
      [
        process.execPath,
        "fafa",
        "--project",
        root,
        "--json",
        "export",
        "content/hello.md",
        "--format",
        "png",
        "--width",
        "430",
      ],
      command.io,
      {
        exportArticle: async (_service, _article, options) => {
          expect(options).toEqual({ format: "png", appearance: "day", width: 430 });
          return {
            articleId: "hello",
            format: "png",
            bytes: TINY_PNG,
            mimeType: "image/png",
            extension: "png",
            buildHash: "png-build",
            browserSource: "managed",
            appearance: "day",
          };
        },
      },
    );

    const output = join(root, ".fafa", "exports", "hello.png");
    expect(code).toBe(0);
    expect(await readFile(output)).toEqual(TINY_PNG);
    expect(JSON.parse(command.stdout.join(""))).toMatchObject({
      ok: true,
      command: "export",
      data: {
        format: "png",
        appearance: "day",
        output,
        buildHash: "png-build",
        browserSource: "managed",
      },
    });
  });

  it.each([
    ["unknown format", ["--format", "docx"]],
    ["unknown appearance", ["--appearance", "dusk"]],
    ["PNG width below 240", ["--format", "png", "--width", "239"]],
    ["PNG width above 2000", ["--format", "png", "--width", "2001"]],
  ])("rejects %s with usage exit code 2", async (_name, exportOptions) => {
    const { root } = await projectFixture();
    const command = capture();
    const code = await runCli(
      [process.execPath, "fafa", "--project", root, "--json", "export", "content/hello.md", ...exportOptions],
      command.io,
    );

    expect(code).toBe(2);
    expect(JSON.parse(command.stdout.join(""))).toMatchObject({
      ok: false,
      error: { code: "CONFIG_INVALID", exitCode: 2 },
    });
  });

  it("reports browser status from an explicit home outside any FaFa project", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "fafa-cli-non-project-"));
    const home = await mkdtemp(join(tmpdir(), "fafa-cli-browser-home-"));
    temporaryDirectories.push(cwd, home);
    const previousCwd = process.cwd();
    const command = capture();
    try {
      process.chdir(cwd);
      const code = await runCli(
        [process.execPath, "fafa", "--home", home, "--json", "browser", "status"],
        command.io,
        {
          inspectExportBrowser: async (receivedHome) => {
            expect(receivedHome).toBe(home);
            return { status: "missing", source: "missing" };
          },
        },
      );

      expect(code).toBe(0);
      expect(JSON.parse(command.stdout.join(""))).toEqual({
        ok: true,
        command: "browser.status",
        data: { status: "missing", source: "missing" },
      });
      await expect(access(join(cwd, ".fafa"))).rejects.toThrow();
    } finally {
      process.chdir(previousCwd);
    }
  });

  it("installs from FAFA_HOME outside any FaFa project only after the explicit command", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "fafa-cli-non-project-"));
    const home = await mkdtemp(join(tmpdir(), "fafa-cli-browser-home-"));
    temporaryDirectories.push(cwd, home);
    const previousCwd = process.cwd();
    const previousHome = process.env.FAFA_HOME;
    const command = capture();
    try {
      process.chdir(cwd);
      process.env.FAFA_HOME = home;
      const code = await runCli([process.execPath, "fafa", "--json", "browser", "install"], command.io, {
        installExportBrowser: async (receivedHome) => {
          expect(receivedHome).toBe(home);
          return {
            status: "ready",
            source: "managed",
            executablePath: join(home, "browsers", "chromium-headless-shell"),
          };
        },
      });

      expect(code).toBe(0);
      expect(JSON.parse(command.stdout.join(""))).toEqual({
        ok: true,
        command: "browser.install",
        data: {
          status: "ready",
          source: "managed",
          executablePath: join(home, "browsers", "chromium-headless-shell"),
        },
      });
      await expect(access(join(cwd, ".fafa"))).rejects.toThrow();
    } finally {
      process.chdir(previousCwd);
      if (previousHome === undefined) delete process.env.FAFA_HOME;
      else process.env.FAFA_HOME = previousHome;
    }
  });

  it("supports stdin only with an explicit source note identity", async () => {
    const { root } = await projectFixture();
    const markdown =
      "---\nid: stdin-article\ntitle: From stdin\n---\n# From stdin\n\n![cover](hello/cover.png)\n";
    const command = capture(markdown);
    const code = await runCli(
      [
        process.execPath,
        "fafa",
        "--project",
        root,
        "--json",
        "check",
        "-",
        "--source-path",
        "content/hello.md",
      ],
      command.io,
    );

    expect(code).toBe(0);
    expect(JSON.parse(command.stdout.join(""))).toMatchObject({
      ok: true,
      command: "check",
      data: { articleId: "stdin-article" },
    });
  });

  it("returns a stable usage exit code and JSON error", async () => {
    const command = capture();
    const code = await runCli([process.execPath, "fafa", "--json", "check"], command.io);

    expect(code).toBe(2);
    expect(JSON.parse(command.stdout.join(""))).toMatchObject({
      ok: false,
      error: { code: "CLI_USAGE", exitCode: 2 },
    });
  });

  it("does not expose a public publish command", () => {
    const command = capture();
    const names = createCli(command.io).commands.map((item) => item.name());
    expect(names).not.toContain("publish");
  });

  it("stores account credentials in user config without printing the secret", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-cli-home-"));
    temporaryDirectories.push(home);
    process.env.FAFA_TEST_APP_SECRET = "secret-value";
    try {
      const add = capture();
      const addCode = await runCli(
        [
          process.execPath,
          "fafa",
          "--home",
          home,
          "--json",
          "account",
          "add",
          "--id",
          "main",
          "--name",
          "主账号",
          "--app-id",
          "wx-test",
          "--app-secret-env",
          "FAFA_TEST_APP_SECRET",
        ],
        add.io,
      );
      const list = capture();
      const listCode = await runCli(
        [process.execPath, "fafa", "--home", home, "--json", "account", "list"],
        list.io,
      );

      expect(addCode).toBe(0);
      expect(listCode).toBe(0);
      expect(add.stdout.join("")).not.toContain("secret-value");
      expect(list.stdout.join("")).not.toContain("secret-value");
      expect(await readFile(join(home, "config.json"), "utf8")).toContain('"appSecret": "secret-value"');
    } finally {
      delete process.env.FAFA_TEST_APP_SECRET;
    }
  });
});
