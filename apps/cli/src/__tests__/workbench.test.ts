import { mkdir, mkdtemp, readFile, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProject } from "@fafa/config";
import { type RunningWebWorkbenchServer, buildWorkbenchUrl, startWebWorkbenchServer } from "@fafa/web-server";
import { afterEach, describe, expect, it } from "vitest";
import { resolveWebDistDir } from "../commands/workbench";
import { runCli } from "../index";

const runningServers: RunningWebWorkbenchServer[] = [];

afterEach(async () => {
  while (runningServers.length > 0) {
    const server = runningServers.pop();
    if (server) await server.close();
  }
});

function captureIo() {
  let stdout = "";
  let stderr = "";
  return {
    io: {
      stdout: (chunk: string) => {
        stdout += chunk;
      },
      stderr: (chunk: string) => {
        stderr += chunk;
      },
      readStdin: async () => "",
    },
    readStdout: () => stdout,
    readStderr: () => stderr,
  };
}

async function createSampleArticle(
  projectRoot: string,
  relPath: string,
  title = "测试文章",
): Promise<string> {
  const fullPath = join(projectRoot, relPath);
  await mkdir(join(fullPath, ".."), { recursive: true });
  await writeFile(fullPath, `---\ntitle: ${title}\n---\n\n正文内容。\n`, "utf8");
  return fullPath;
}

describe("CLI workbench and service commands", () => {
  it("builds stable workbench URLs for library, article, and inspector tab targets", () => {
    expect(buildWorkbenchUrl("http://127.0.0.1:47890")).toBe("http://127.0.0.1:47890/");
    expect(buildWorkbenchUrl("http://127.0.0.1:47890/", { libraryId: "demo-1" })).toBe(
      "http://127.0.0.1:47890/libraries/demo-1",
    );
    expect(
      buildWorkbenchUrl("http://127.0.0.1:47890", {
        libraryId: "demo-1",
        articlePath: "content/hello.md",
        tab: "deliver",
      }),
    ).toBe("http://127.0.0.1:47890/libraries/demo-1?article=content%2Fhello.md&tab=deliver");
    expect(
      buildWorkbenchUrl("http://127.0.0.1:47890", {
        libraryId: "demo-1",
        articlePath: "文章/示例.md",
        tab: "style",
      }),
    ).toBe("http://127.0.0.1:47890/libraries/demo-1?article=%E6%96%87%E7%AB%A0%2F%E7%A4%BA%E4%BE%8B.md");
  });

  it("reuses a running local daemon on `fafa ui [dir]` and opens a reusable library URL", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "fafa-cli-ui-home-")));
    const projectRoot = await realpath(await mkdtemp(join(tmpdir(), "fafa-cli-ui-proj-")));
    await createProject(projectRoot);

    const server = await startWebWorkbenchServer({
      home,
      port: 0,
      writeDaemonState: true,
    });
    runningServers.push(server);

    const openedUrls: string[] = [];
    const captured = captureIo();
    const exitCode = await runCli(
      ["node", "fafa", "--json", "--home", home, "ui", projectRoot],
      captured.io,
      {
        openBrowser: async (url) => {
          openedUrls.push(url);
        },
      },
    );

    expect(exitCode).toBe(0);
    const parsed = JSON.parse(captured.readStdout()) as {
      ok: boolean;
      data: {
        mode: string;
        running: boolean;
        url: string;
        launchUrl: string;
        libraryId: string;
        port: number;
      };
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.data.mode).toBe("reused");
    expect(parsed.data.running).toBe(true);
    expect(parsed.data.url).toBe(server.url);
    expect(parsed.data.port).toBe(server.port);
    expect(parsed.data.libraryId).toBeTruthy();
    expect(parsed.data.launchUrl).toBe(
      `${server.url}/libraries/${encodeURIComponent(parsed.data.libraryId)}`,
    );
    expect(openedUrls).toEqual([parsed.data.launchUrl]);

    const pageRes = await fetch(parsed.data.launchUrl);
    expect(pageRes.status).toBe(200);
  });

  it("resolves direct article and tab URLs with --print-url without opening a browser", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "fafa-cli-ui-article-home-")));
    const projectRoot = await realpath(await mkdtemp(join(tmpdir(), "fafa-cli-ui-article-proj-")));
    await createProject(projectRoot);
    const articleAbsolute = await createSampleArticle(projectRoot, "content/hello-fafa.md");

    const server = await startWebWorkbenchServer({
      home,
      port: 0,
      writeDaemonState: true,
    });
    runningServers.push(server);

    const openedUrls: string[] = [];
    const jsonCap = captureIo();
    const jsonExit = await runCli(
      [
        "node",
        "fafa",
        "--json",
        "--home",
        home,
        "ui",
        "--article",
        articleAbsolute,
        "--tab",
        "deliver",
        "--print-url",
      ],
      jsonCap.io,
      {
        openBrowser: async (url) => {
          openedUrls.push(url);
        },
      },
    );

    expect(jsonExit).toBe(0);
    expect(openedUrls).toEqual([]);
    const parsed = JSON.parse(jsonCap.readStdout()) as {
      ok: boolean;
      data: {
        mode: string;
        running: boolean;
        launchUrl: string;
        libraryId: string;
        articlePath: string;
        tab: string;
      };
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.data.mode).toBe("reused");
    expect(parsed.data.running).toBe(true);
    expect(parsed.data.articlePath).toBe("content/hello-fafa.md");
    expect(parsed.data.tab).toBe("deliver");
    expect(parsed.data.launchUrl).toBe(
      `${server.url}/libraries/${encodeURIComponent(parsed.data.libraryId)}?article=content%2Fhello-fafa.md&tab=deliver`,
    );

    const textCap = captureIo();
    const textExit = await runCli(
      [
        "node",
        "fafa",
        "--home",
        home,
        "ui",
        projectRoot,
        "--article",
        "content/hello-fafa.md",
        "--print-url",
      ],
      textCap.io,
    );
    expect(textExit).toBe(0);
    expect(textCap.readStdout().trim()).toBe(
      `${server.url}/libraries/${encodeURIComponent(parsed.data.libraryId)}?article=content%2Fhello-fafa.md`,
    );
  });

  it("auto-starts a background daemon for --print-url and prints a live URL without blocking", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "fafa-cli-ui-auto-home-")));
    const projectRoot = await realpath(await mkdtemp(join(tmpdir(), "fafa-cli-ui-auto-proj-")));
    await createProject(projectRoot);
    await createSampleArticle(projectRoot, "content/draft.md");

    const openedUrls: string[] = [];
    const captured = captureIo();
    const exitCode = await runCli(
      [
        "node",
        "fafa",
        "--json",
        "--home",
        home,
        "ui",
        projectRoot,
        "--article",
        "content/draft.md",
        "--port",
        "48999",
        "--print-url",
      ],
      captured.io,
      {
        openBrowser: async (url) => {
          openedUrls.push(url);
        },
        startDetachedDaemon: async ({ home: targetHome, port }) => {
          const started = await startWebWorkbenchServer({
            home: targetHome,
            port: 0,
            writeDaemonState: true,
          });
          runningServers.push(started);
          expect(port).toBe(48999);
          return {
            running: true,
            url: started.url,
            port: started.port,
            pid: process.pid,
          };
        },
      },
    );

    expect(exitCode).toBe(0);
    expect(openedUrls).toEqual([]);
    const parsed = JSON.parse(captured.readStdout()) as {
      ok: boolean;
      data: {
        mode: string;
        running: boolean;
        url: string;
        launchUrl: string;
        port: number;
        pid: number;
        libraryId: string;
        articlePath: string;
      };
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.data.mode).toBe("started-background");
    expect(parsed.data.running).toBe(true);
    expect(parsed.data.articlePath).toBe("content/draft.md");
    expect(parsed.data.launchUrl).toBe(
      `${parsed.data.url}/libraries/${encodeURIComponent(parsed.data.libraryId)}?article=content%2Fdraft.md`,
    );

    const pageRes = await fetch(parsed.data.launchUrl);
    expect(pageRes.status).toBe(200);
  });

  it("prints only the raw URL in plain mode and fails cleanly when background daemon fails to start", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "fafa-cli-ui-fail-home-")));
    const projectRoot = await realpath(await mkdtemp(join(tmpdir(), "fafa-cli-ui-fail-proj-")));
    await createProject(projectRoot);
    await createSampleArticle(projectRoot, "content/draft.md");

    const failCap = captureIo();
    const failExit = await runCli(
      ["node", "fafa", "--json", "--home", home, "ui", projectRoot, "--print-url"],
      failCap.io,
      {
        startDetachedDaemon: async () => ({ running: false }),
      },
    );
    expect(failExit).toBe(1);
    expect(failCap.readStdout()).toContain("INTERNAL_ERROR");

    const plainCap = captureIo();
    const plainExit = await runCli(
      ["node", "fafa", "--home", home, "ui", projectRoot, "--article", "content/draft.md", "--print-url"],
      plainCap.io,
      {
        startDetachedDaemon: async ({ home: targetHome }) => {
          const started = await startWebWorkbenchServer({
            home: targetHome,
            port: 0,
            writeDaemonState: true,
          });
          runningServers.push(started);
          return {
            running: true,
            url: started.url,
            port: started.port,
            pid: process.pid,
          };
        },
      },
    );
    expect(plainExit).toBe(0);
    expect(plainCap.readStderr()).toBe("");
    const printedUrl = plainCap.readStdout().trim();
    expect(printedUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/libraries\/.+\?article=content%2Fdraft\.md$/);
    const res = await fetch(printedUrl);
    expect(res.status).toBe(200);
  });

  it("rejects conflicting or invalid ui options", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "fafa-cli-ui-err-home-")));
    const projectRoot = await realpath(await mkdtemp(join(tmpdir(), "fafa-cli-ui-err-proj-")));
    await createProject(projectRoot);

    const conflictCap = captureIo();
    expect(
      await runCli(
        ["node", "fafa", "--json", "--home", home, "ui", projectRoot, "--foreground", "--print-url"],
        conflictCap.io,
      ),
    ).toBe(2);
    expect(conflictCap.readStdout()).toContain("CONFIG_INVALID");

    const badTabCap = captureIo();
    expect(
      await runCli(
        ["node", "fafa", "--json", "--home", home, "ui", projectRoot, "--tab", "unknown", "--print-url"],
        badTabCap.io,
      ),
    ).toBe(2);
    expect(badTabCap.readStdout()).toContain("CONFIG_INVALID");

    const tabNoProjectCap = captureIo();
    expect(
      await runCli(
        ["node", "fafa", "--json", "--home", home, "ui", "--tab", "deliver", "--print-url"],
        tabNoProjectCap.io,
      ),
    ).toBe(2);
    expect(tabNoProjectCap.readStdout()).toContain("CONFIG_INVALID");

    const missingArticleCap = captureIo();
    expect(
      await runCli(
        [
          "node",
          "fafa",
          "--json",
          "--home",
          home,
          "ui",
          projectRoot,
          "--article",
          "content/missing.md",
          "--print-url",
        ],
        missingArticleCap.io,
      ),
    ).toBe(2);
    expect(missingArticleCap.readStdout()).toContain("ARTICLE_NOT_FOUND");
  });

  it("reports service status in JSON and rejects invalid --port values", async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), "fafa-cli-svc-home-")));
    const statusCap = captureIo();
    const statusCode = await runCli(
      ["node", "fafa", "--json", "--home", home, "service", "status"],
      statusCap.io,
    );
    expect(statusCode).toBe(0);
    const statusJson = JSON.parse(statusCap.readStdout()) as {
      ok: boolean;
      data: { running: boolean; port: number };
    };
    expect(statusJson.ok).toBe(true);
    expect(statusJson.data.running).toBe(false);
    expect(statusJson.data.port).toBe(47890);

    const badPortCap = captureIo();
    const badCode = await runCli(
      ["node", "fafa", "--json", "--home", home, "ui", "--port", "99999"],
      badPortCap.io,
    );
    expect(badCode).toBe(2);
    expect(badPortCap.readStdout()).toContain("CONFIG_INVALID");
  });

  it("resolves built apps/web/dist assets instead of raw Vite source index.html", async () => {
    const resolved = await resolveWebDistDir();
    expect(resolved).toBeTruthy();
    expect(resolved?.replaceAll("\\", "/")).toMatch(/\/apps\/web\/dist$/);
    const html = await readFile(join(resolved!, "index.html"), "utf8");
    expect(html).not.toContain("/src/main.tsx");
    expect(html).toContain("/assets/");
  });
});
