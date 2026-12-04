import { assert, mockHost, mountWorker, test } from "orca/testing";
import type * as WorkerModule from "../worker.ts";

const workerEntry = "../dist/worker.mjs";

test("activates worker, responds to fafa.state, and runs commands cleanly", async () => {
  const main = (await import(workerEntry)) as typeof WorkerModule;
  const host = mockHost({
    results: {
      "workspace.list": { workspaces: [], truncated: false },
      "workspace.readContext": null,
      "statusBar.update": { ok: true },
      "notifications.show": { delivered: true },
    },
  });

  const worker = await mountWorker(main, { host });
  const state = await worker.request("fafa.state", { locale: "en" });
  assert.equal(state.projects.length, 0);
  assert.equal(state.activeProjectRoot, null);
  assert.ok(state.presets.themes.length > 0);

  const refreshResult = await worker.command("fafa.refresh");
  assert.equal(typeof refreshResult, "string");
  assert.ok(String(refreshResult).includes("FaFa refreshed"));
  assert.ok(worker.posts.some((entry) => entry.event === "fafa.stateChanged"));

  await worker.emit("workspace.changed", { context: null });
  assert.deepEqual(worker.refusals, []);
  await worker.deactivate();
});
