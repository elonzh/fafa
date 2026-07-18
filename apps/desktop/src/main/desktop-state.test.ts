import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DesktopStateStore } from "./desktop-state.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

async function fixture(): Promise<{ directory: string; store: DesktopStateStore }> {
  const directory = await mkdtemp(join(tmpdir(), "fafa-desktop-state-"));
  temporaryDirectories.push(directory);
  return { directory, store: new DesktopStateStore(join(directory, "desktop-state.json")) };
}

describe("DesktopStateStore", () => {
  it("keeps the latest project first without duplicates", async () => {
    const { store } = await fixture();

    await store.rememberProject("/projects/first", "2026-07-18T01:00:00.000Z");
    await store.rememberProject("/projects/second", "2026-07-18T02:00:00.000Z");
    const recent = await store.rememberProject("/projects/first", "2026-07-18T03:00:00.000Z");

    expect(recent).toEqual([
      { path: "/projects/first", openedAt: "2026-07-18T03:00:00.000Z" },
      { path: "/projects/second", openedAt: "2026-07-18T02:00:00.000Z" },
    ]);
  });

  it("limits history, forgets unavailable projects, and writes private JSON", async () => {
    const { directory, store } = await fixture();
    for (let index = 0; index < 12; index += 1) {
      await store.rememberProject(
        `/projects/${index}`,
        `2026-07-18T00:00:${String(index).padStart(2, "0")}.000Z`,
      );
    }

    const recent = await store.forgetProject("/projects/11");
    const statePath = join(directory, "desktop-state.json");
    const persisted = JSON.parse(await readFile(statePath, "utf8"));

    expect(recent).toHaveLength(9);
    expect(recent[0]?.path).toBe("/projects/10");
    expect(persisted).toMatchObject({ version: 1, recentProjects: recent });
    expect((await stat(statePath)).mode & 0o777).toBe(0o600);
  });

  it("recovers from malformed internal state", async () => {
    const { directory, store } = await fixture();
    await writeFile(join(directory, "desktop-state.json"), "{not-json");

    await expect(store.listRecentProjects()).resolves.toEqual([]);
  });
});
