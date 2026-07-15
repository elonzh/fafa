import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type CliIo, createCli, runCli } from "./index.js";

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

  const contentDir = join(root, "content");
  const sourcePath = join(contentDir, "hello.md");
  await mkdir(join(contentDir, "hello"), { recursive: true });
  await writeFile(join(contentDir, "hello", "cover.png"), TINY_PNG);
  await writeFile(sourcePath, "---\nid: hello\n---\n# Hello\n\n![cover](hello/cover.png)\n");
  await writeFile(
    join(contentDir, "hello.wechat.main.yaml"),
    "platform: wechat\naccount: main\ntitle: Hello\ncomments:\n  open: false\n  fansOnly: false\n",
  );
  return { root };
}

describe("fafa CLI", () => {
  it("checks and renders an article with stable JSON output", async () => {
    const { root } = await projectFixture();
    const check = capture();
    const checkCode = await runCli(
      [
        process.execPath,
        "fafa",
        "--project",
        root,
        "--json",
        "check",
        "content/hello.md",
        "--account",
        "main",
      ],
      check.io,
    );
    const checked = JSON.parse(check.stdout.join(""));

    const render = capture();
    const renderCode = await runCli(
      [
        process.execPath,
        "fafa",
        "--project",
        root,
        "--json",
        "render",
        "content/hello.md",
        "--account",
        "main",
      ],
      render.io,
    );
    const rendered = JSON.parse(render.stdout.join(""));

    expect(checkCode).toBe(0);
    expect(checked).toMatchObject({ ok: true, command: "check", data: { articleId: "hello" } });
    expect(renderCode).toBe(0);
    expect(rendered).toMatchObject({ ok: true, command: "render", data: { articleId: "hello" } });
    expect(rendered.data.output).toContain(".fafa/previews/hello.main.html");

    const dryRun = capture();
    const dryRunCode = await runCli(
      [
        process.execPath,
        "fafa",
        "--project",
        root,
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
    expect(JSON.parse(dryRun.stdout.join(""))).toMatchObject({
      ok: true,
      command: "draft.push.dry-run",
      data: { action: "create" },
    });
  });

  it("supports stdin only with an explicit source note identity", async () => {
    const { root } = await projectFixture();
    const markdown = "---\nid: stdin-article\n---\n# From stdin\n\n![cover](hello/cover.png)\n";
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
        "--account",
        "main",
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
