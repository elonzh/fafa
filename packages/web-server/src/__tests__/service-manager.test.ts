import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  LINUX_SYSTEMD_UNIT,
  MACOS_LAUNCHD_LABEL,
  WINDOWS_TASK_NAME,
  installUserService,
  readServiceLogs,
  renderLaunchdPlist,
  renderSystemdUnit,
  renderWindowsServiceScript,
  uninstallUserService,
} from "../index";

describe("cross-platform background service manager", () => {
  it("renders valid macOS launchd plist, Linux systemd unit, and Windows launcher script", () => {
    const plist = renderLaunchdPlist({
      nodePath: "/opt/homebrew/bin/node",
      cliScript: "/usr/local/lib/node_modules/@elonzh/fafa/dist/bin.js",
      home: "/Users/alice/Library/Application Support/fafa",
      port: 47890,
      logPath: "/Users/alice/Library/Logs/fafa/daemon.log",
      pathEnv: "/opt/homebrew/bin:/usr/bin",
    });
    expect(plist).toContain(MACOS_LAUNCHD_LABEL);
    expect(plist).toContain("<string>--foreground</string>");
    expect(plist).toContain("<string>47890</string>");
    expect(plist).toContain("<key>RunAtLoad</key>");

    const unit = renderSystemdUnit({
      nodePath: "/usr/bin/node",
      cliScript: "/usr/lib/node_modules/@elonzh/fafa/dist/bin.js",
      home: "/home/alice/.config/fafa",
      port: 47890,
      logPath: "/home/alice/.config/fafa/logs/daemon.log",
    });
    expect(unit).toContain("ExecStart=");
    expect(unit).toContain("--port 47890");
    expect(unit).toContain("WantedBy=default.target");

    const cmd = renderWindowsServiceScript({
      nodePath: "C:\\Program Files\\nodejs\\node.exe",
      cliScript: "C:\\Users\\alice\\AppData\\Roaming\\npm\\node_modules\\@elonzh\\fafa\\dist\\bin.js",
      home: "C:\\Users\\alice\\.config\\fafa",
      port: 47890,
      logPath: "C:\\Users\\alice\\.config\\fafa\\logs\\daemon.log",
    });
    expect(cmd).toContain("--foreground --no-open --port 47890");
  });

  it("installs and uninstalls macOS, Linux, and Windows services via injected runner", async () => {
    for (const platform of ["darwin", "linux", "win32"] as const) {
      const home = await mkdtemp(join(tmpdir(), `fafa-svc-home-${platform}-`));
      const userHome = await mkdtemp(join(tmpdir(), `fafa-svc-user-${platform}-`));
      const calls: { command: string; args: string[] }[] = [];
      const runner = async (command: string, args: string[]) => {
        calls.push({ command, args });
        return { stdout: "", stderr: "", exitCode: 0 };
      };

      const installed = await installUserService({
        home,
        userHome,
        platform,
        port: 47890,
        nodePath: "/usr/bin/node",
        cliScript: "/fake/bin.js",
        uid: 501,
        runner,
      });
      expect(installed.installed).toBe(true);
      const written = await readFile(installed.serviceFile, "utf8");
      expect(written).toContain("47890");

      if (platform === "darwin") {
        expect(calls.some((c) => c.command === "launchctl" && c.args[0] === "bootstrap")).toBe(true);
      } else if (platform === "linux") {
        expect(calls.some((c) => c.command === "systemctl" && c.args.includes(LINUX_SYSTEMD_UNIT))).toBe(
          true,
        );
      } else {
        expect(calls.some((c) => c.command === "schtasks" && c.args.includes(WINDOWS_TASK_NAME))).toBe(true);
      }

      await writeFile(installed.logPath, "line-1\nline-2\nline-3\n", "utf8");
      const logs = await readServiceLogs({ home, userHome, platform, lines: 2 });
      expect(logs.lines).toEqual(["line-2", "line-3"]);

      const removed = await uninstallUserService({
        home,
        userHome,
        platform,
        uid: 501,
        runner,
      });
      expect(removed.installed).toBe(false);
    }
  });
});
