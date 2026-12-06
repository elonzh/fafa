import { mkdtemp, readFile, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProject } from "@fafa/config";
import { type RunningWebWorkbenchServer, startWebWorkbenchServer } from "@fafa/web-server";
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

describe("CLI workbench and service commands", () => {
  it("reuses a running local daemon on `fafa ui [dir]` and opens an authorized library URL", async () => {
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
      data: { mode: string; url: string; launchUrl: string; libraryId: string; port: number };
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.data.mode).toBe("reused");
    expect(parsed.data.url).toBe(server.url);
    expect(parsed.data.port).toBe(server.port);
    expect(parsed.data.libraryId).toBeTruthy();
    expect(parsed.data.launchUrl).toContain("/auth/exchange?ticket=");
    expect(openedUrls).toEqual([parsed.data.launchUrl]);

    // Verify the issued ticket actually authenticates!
    const exchangeRes = await fetch(parsed.data.launchUrl, { redirect: "manual" });
    expect(exchangeRes.status).toBe(302);
    expect(exchangeRes.headers.get("location")).toBe(
      `/libraries/${encodeURIComponent(parsed.data.libraryId)}`,
    );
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
