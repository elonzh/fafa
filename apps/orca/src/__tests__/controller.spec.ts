import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FaFaError } from "@fafa/domain";
import type { OrcaWorkerApi } from "orca/worker";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FaFaOrcaController, type OrcaWechatClient } from "../controller.ts";

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

interface MockWorkspaceEntry {
  id: string;
  kind: "worktree" | "folder";
  name: string;
  path: string;
  hostId: string | null;
}

function createFakeOrcaWorker(options: {
  home: string;
  workspaces: MockWorkspaceEntry[];
  focusedId?: string | null;
}) {
  const storage = new Map<string, unknown>();
  const settings: Record<string, unknown> = {
    home: options.home,
    browserPath: "",
    operationLimit: 50,
    autoRefreshPreview: true,
  };
  const posts: { event: string; payload: unknown }[] = [];
  const openedFiles: { workspaceId: string; path: string }[] = [];
  const statusUpdates: unknown[] = [];

  const orca = {
    api: { major: 1, minor: 10 },
    grantedCapabilities: [
      "workspace:read",
      "workspace:write",
      "notifications:show",
      "storage:own",
      "settings:own",
    ],
    log: vi.fn(),
    commands: { register: vi.fn() },
    events: { on: vi.fn(() => ({ dispose: vi.fn() })) },
    hooks: { on: vi.fn(() => ({ dispose: vi.fn() })) },
    panels: {
      handle: vi.fn(),
      post: vi.fn((event: string, payload: unknown) => {
        posts.push({ event, payload });
      }),
    },
    storage: {
      get: vi.fn(async (key: string) => (storage.has(key) ? storage.get(key) : null)),
      set: vi.fn(async (key: string, value: unknown) => {
        storage.set(key, value);
      }),
      delete: vi.fn(async (key: string) => {
        storage.delete(key);
      }),
      keys: vi.fn(async () => [...storage.keys()]),
      onDidChange: vi.fn(() => ({ dispose: vi.fn() })),
    },
    settings: {
      get: vi.fn(async (key?: string) => (key ? settings[key] : { ...settings })),
      set: vi.fn(async (key: string, value: unknown) => {
        settings[key] = value;
      }),
      onDidChange: vi.fn(() => ({ dispose: vi.fn() })),
    },
    secrets: {
      get: vi.fn(async () => null),
      set: vi.fn(async () => {}),
      delete: vi.fn(async () => {}),
    },
    host: {
      has: vi.fn(() => true),
      call: vi.fn(async (method: string, params?: Record<string, unknown>) => {
        if (method === "workspace.list") {
          return { workspaces: options.workspaces, truncated: false };
        }
        if (method === "workspace.readContext") {
          const focused = options.workspaces.find((item) => item.id === options.focusedId);
          if (!focused) return null;
          return {
            workspaceId: focused.id,
            branch: "main",
            displayName: focused.name,
            terminals: [],
          };
        }
        if (method === "editor.open") {
          openedFiles.push({
            workspaceId: String(params?.workspaceId ?? ""),
            path: String(params?.path ?? ""),
          });
          return { opened: true };
        }
        if (method === "statusBar.update") {
          statusUpdates.push(params);
          return { ok: true };
        }
        if (method === "notifications.show") {
          return { delivered: true };
        }
        throw new Error(`Unexpected host method: ${method}`);
      }),
    },
  };

  return {
    orca: orca as unknown as OrcaWorkerApi,
    posts,
    openedFiles,
    statusUpdates,
    storage,
  };
}

function createMockWechatClient(): OrcaWechatClient {
  return {
    probeDraftCapability: vi.fn(async () => ({
      ok: true,
      draftApi: true,
      checkedAt: "2026-07-01T10:00:00.000Z",
    })),
    uploadArticleImage: vi.fn(async () => ({
      url: "https://mmbiz.qpic.cn/mock/inline.png",
    })),
    uploadPermanentImage: vi.fn(async () => ({
      mediaId: "cover-media-1",
      url: "https://mmbiz.qpic.cn/mock/cover.png",
    })),
    createDraft: vi.fn(async () => "draft-media-001"),
    updateDraft: vi.fn(async () => {}),
  };
}

describe("FaFaOrcaController", () => {
  let tempRoot: string;
  let homeDir: string;
  let vaultDir: string;
  let uninitDir: string;
  let nestedDir: string;

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), "fafa-orca-test-"));
    homeDir = join(tempRoot, "fafa-home");
    vaultDir = join(tempRoot, "vault");
    uninitDir = join(tempRoot, "plain-workspace");
    nestedDir = join(vaultDir, "nested-library");

    await mkdir(join(vaultDir, "articles", "hello"), { recursive: true });
    await mkdir(uninitDir, { recursive: true });
    await mkdir(nestedDir, { recursive: true });

    await writeFile(join(vaultDir, "fafa.config.yaml"), "version: 1\n", "utf8");
    await writeFile(join(nestedDir, "fafa.config.yaml"), "version: 1\n", "utf8");
    await writeFile(join(vaultDir, "articles", "hello", "cover.png"), PNG_1X1);
    await writeFile(
      join(vaultDir, "articles", "hello", "index.md"),
      [
        "---",
        'title: "Hello Orca"',
        'author: "FaFa"',
        'cover: "./cover.png"',
        "---",
        "",
        "Hello from **FaFa** in Orca.",
        "",
        "![Cover](./cover.png)",
      ].join("\n"),
      "utf8",
    );
  });

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  it("discovers only top-level local workspace roots with fafa.config.yaml", async () => {
    const fake = createFakeOrcaWorker({
      home: homeDir,
      focusedId: "ws-vault",
      workspaces: [
        { id: "ws-vault", kind: "folder", name: "Vault", path: vaultDir, hostId: "local" },
        { id: "ws-plain", kind: "folder", name: "Plain", path: uninitDir, hostId: null },
        { id: "ws-remote", kind: "worktree", name: "Remote", path: vaultDir, hostId: "ssh:box" },
      ],
    });
    const controller = new FaFaOrcaController(fake.orca, {
      createWechatClient: () => createMockWechatClient(),
      inspectBrowser: async () => ({ status: "missing", source: "missing" }),
    });

    const state = await controller.getState("zh-CN");
    expect(state.projects).toHaveLength(1);
    expect(state.projects[0]?.root).toBe(vaultDir);
    expect(state.projects[0]?.articles.map((item) => item.path)).toEqual(["articles/hello/index.md"]);
    expect(state.activeProjectRoot).toBe(vaultDir);
    expect(state.selectedArticlePath).toBe("articles/hello/index.md");
    expect(fake.statusUpdates.length).toBeGreaterThan(0);
  });

  it("initializes a library, updates defaults & front matter, previews, and exports HTML", async () => {
    const fake = createFakeOrcaWorker({
      home: homeDir,
      focusedId: "ws-plain",
      workspaces: [
        { id: "ws-plain", kind: "folder", name: "Plain", path: uninitDir, hostId: "local" },
        { id: "ws-vault", kind: "folder", name: "Vault", path: vaultDir, hostId: "local" },
      ],
    });
    const controller = new FaFaOrcaController(fake.orca, {
      createWechatClient: () => createMockWechatClient(),
      inspectBrowser: async () => ({ status: "missing", source: "missing" }),
    });

    const initialized = await controller.initLibrary(undefined, "en");
    expect(initialized.projects.some((project) => project.root === uninitDir)).toBe(true);

    const updatedDefaults = await controller.setProjectDefaults({
      root: vaultDir,
      theme: "elegant",
      codeTheme: "github-dark",
      imageCaption: "alt-first",
      locale: "en",
    });
    const vaultProject = updatedDefaults.projects.find((project) => project.root === vaultDir);
    expect(vaultProject?.theme).toBe("elegant");
    expect(vaultProject?.codeTheme).toBe("github-dark");
    expect(vaultProject?.imageCaption).toBe("alt-first");

    const preview = await controller.setArticleOption({
      root: vaultDir,
      articlePath: "articles/hello/index.md",
      field: "theme",
      value: "default",
      locale: "en",
    });
    expect(preview.theme.reference).toBe("default");
    expect(preview.inlineHtml).toContain("Hello from");
    expect(preview.inlineHtml).toContain("data:image/png;base64,");

    const exported = await controller.exportArticle({
      root: vaultDir,
      articlePath: "articles/hello/index.md",
      format: "html",
      appearance: "night",
    });
    expect(exported.status).toBe("exported");
    expect(exported.filename).toContain(".html");
    expect(exported.outputPath).toBeTruthy();
    const written = await readFile(exported.outputPath ?? "", "utf8");
    expect(written).toContain("Hello from");

    const opened = await controller.openArticle(vaultDir, "articles/hello/index.md");
    expect(opened.opened).toBe(true);
    expect(fake.openedFiles).toContainEqual({
      workspaceId: "ws-vault",
      path: "articles/hello/index.md",
    });
  });

  it("enforces preflight, explicit confirmation, and buildHash matching before pushing drafts", async () => {
    const wechat = createMockWechatClient();
    const fake = createFakeOrcaWorker({
      home: homeDir,
      focusedId: "ws-vault",
      workspaces: [{ id: "ws-vault", kind: "folder", name: "Vault", path: vaultDir, hostId: "local" }],
    });
    const controller = new FaFaOrcaController(fake.orca, {
      createWechatClient: () => wechat,
      inspectBrowser: async () => ({ status: "missing", source: "missing" }),
    });

    await controller.upsertAccount({
      id: "main",
      name: "Main Account",
      appId: "wx-test-id",
      appSecret: "wx-test-secret",
      test: true,
      locale: "en",
    });

    const probe = await controller.probeAccount("main");
    expect(probe.ok).toBe(true);
    expect(wechat.probeDraftCapability).toHaveBeenCalledTimes(1);

    const plan = await controller.planDraft({
      root: vaultDir,
      articlePath: "articles/hello/index.md",
      accountId: "main",
    });
    expect(plan.action).toBe("create");
    expect(plan.uploads).toBeGreaterThan(0);

    await expect(
      controller.pushDraft({
        root: vaultDir,
        articlePath: "articles/hello/index.md",
        accountId: "main",
        expectedBuildHash: plan.buildHash,
        confirmed: false,
      }),
    ).rejects.toThrow(FaFaError);

    await expect(
      controller.pushDraft({
        root: vaultDir,
        articlePath: "articles/hello/index.md",
        accountId: "main",
        expectedBuildHash: "stale-hash-0000",
        confirmed: true,
      }),
    ).rejects.toMatchObject({ code: "STALE_BUILD" });

    const receipt = await controller.pushDraft({
      root: vaultDir,
      articlePath: "articles/hello/index.md",
      accountId: "main",
      expectedBuildHash: plan.buildHash,
      confirmed: true,
    });
    expect(receipt.action).toBe("created");
    expect(receipt.mediaId).toBe("draft-media-001");
    expect(wechat.createDraft).toHaveBeenCalledTimes(1);

    const afterState = await controller.getState("en");
    expect(afterState.operations.some((item) => item.id === receipt.operationId)).toBe(true);

    await controller.removeAccount("main", true, "en");
    const afterRemove = await controller.getState("en");
    expect(afterRemove.accounts.items).toHaveLength(0);
  });

  it("reports missing browser cleanly and supports installBrowser recovery", async () => {
    const fake = createFakeOrcaWorker({
      home: homeDir,
      focusedId: "ws-vault",
      workspaces: [{ id: "ws-vault", kind: "folder", name: "Vault", path: vaultDir, hostId: "local" }],
    });
    const controller = new FaFaOrcaController(fake.orca, {
      createWechatClient: () => createMockWechatClient(),
      openService: async (root, options) => {
        const { FaFaService } = await import("@fafa/application");
        return FaFaService.open(root, {
          ...options,
          exporter: {
            inspectRuntime: async () => ({ status: "missing", source: "missing" }),
          },
        });
      },
      inspectBrowser: async () => ({ status: "missing", source: "missing" }),
      installBrowser: async () => ({
        status: "ready",
        source: "managed",
        executablePath: "/tmp/chromium",
      }),
    });

    const missing = await controller.exportArticle({
      root: vaultDir,
      articlePath: "articles/hello/index.md",
      format: "pdf",
      appearance: "day",
    });
    expect(missing.status).toBe("missingBrowser");
    expect(missing.errorCode).toBe("BROWSER_NOT_FOUND");

    const installed = await controller.installBrowser();
    expect(installed.status).toBe("installed");
    expect(installed.browser.available).toBe(true);
    expect(installed.browser.source).toBe("managed");
  });
});
