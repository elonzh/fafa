import { assert, mockHost, mount, test } from "orca/testing";
import type * as WorkspacePanelModule from "../panels/workspace.tsx";
import type { OrcaWorkspaceState } from "../protocol.ts";

const panelEntry = "../dist/workspace.mjs";

async function loadPanel(): Promise<typeof WorkspacePanelModule> {
  return (await import(panelEntry)) as typeof WorkspacePanelModule;
}

function buildState(): OrcaWorkspaceState {
  return {
    focusedWorkspace: {
      id: "ws-1",
      name: "fafa-vault",
      path: "/tmp/fafa-vault",
      hasConfig: true,
    },
    projects: [
      {
        root: "/tmp/fafa-vault",
        workspaceId: "ws-1",
        name: "fafa-vault",
        contentDirs: ["."],
        theme: "default",
        codeTheme: "github-light",
        imageCaption: "none",
        articles: [
          { id: "first-post", name: "First Post", path: "articles/first.md" },
          { id: "second-post", name: "Second Post", path: "articles/second.md" },
        ],
      },
    ],
    activeProjectRoot: "/tmp/fafa-vault",
    selectedArticlePath: "articles/first.md",
    accounts: {
      defaultAccount: "main",
      items: [
        {
          id: "main",
          platform: "wechat",
          name: "Main Official Account",
          appId: "wx112233",
          test: false,
          credentialConfigured: true,
        },
      ],
    },
    selectedAccountId: "main",
    operations: [],
    presets: {
      themes: [{ id: "default", name: "Default" }],
      codeThemes: [{ id: "github-light", name: "GitHub Light" }],
      imageCaptions: [{ id: "none", name: "None" }],
    },
    browser: { available: true, source: "managed" },
    settings: {
      cliPath: "",
      home: "/tmp/.fafa",
      browserPath: "",
      operationLimit: 50,
      autoRefreshPreview: true,
    },
  };
}

test("checks article and completes preflight + explicit draft push confirmation", async () => {
  const pushCalls: unknown[] = [];
  const state = buildState();
  const host = mockHost({
    requests: {
      "fafa.state": () => state,
      "fafa.checkArticle": () => ({
        root: "/tmp/fafa-vault",
        articlePath: "articles/first.md",
        articleId: "first-post",
        title: "First Post",
        buildHash: "1234567890abcdef",
        ok: true,
        errorCount: 0,
        warningCount: 0,
        diagnostics: [],
      }),
      "fafa.planDraft": () => ({
        root: "/tmp/fafa-vault",
        articlePath: "articles/first.md",
        articleId: "first-post",
        accountId: "main",
        accountName: "Main Official Account",
        buildHash: "1234567890abcdef",
        action: "create",
        uploads: 2,
        reusedUploads: 0,
        diagnostics: [],
      }),
      "fafa.pushDraft": (input) => {
        pushCalls.push(input);
        return {
          operationId: "op-42",
          articleId: "first-post",
          accountId: "main",
          mediaId: "media-999",
          buildHash: "1234567890abcdef",
          action: "created",
          deliveredAt: "2026-07-01T00:00:00.000Z",
        };
      },
    },
  });

  const view = await mount(await loadPanel(), { host, locale: "en" });
  assert.ok(view.find({ label: "First Post" }));

  await view.press({ text: "Check Article" });
  assert.ok(view.find({ text: /Validation passed/ }));

  await view.press({ text: "Preflight Draft" });
  assert.ok(view.find({ text: "Confirm Push to WeChat Drafts" }));
  assert.equal(pushCalls.length, 0);

  await view.press({ text: "Confirm Push to WeChat Drafts" });
  assert.equal(pushCalls.length, 1);
  assert.deepEqual(pushCalls[0], {
    root: "/tmp/fafa-vault",
    articlePath: "articles/first.md",
    accountId: "main",
    expectedBuildHash: "1234567890abcdef",
    confirmed: true,
  });
  assert.ok(view.find({ text: /media-999/ }));
  assert.deepEqual(view.errors, []);
  assert.deepEqual(view.warnings, []);
  assert.deepEqual(view.refusals, []);
  await view.unmount();
});

test("handles missing browser error and transitions to retry after browser install", async () => {
  const state = buildState();
  let installed = false;
  const host = mockHost({
    requests: {
      "fafa.state": () => state,
      "fafa.exportArticle": () =>
        installed
          ? {
              status: "exported",
              format: "pdf",
              appearance: "day",
              filename: "first-post.pdf",
              outputPath: "/tmp/fafa-vault/articles/first-post.pdf",
            }
          : {
              status: "missingBrowser",
              format: "pdf",
              appearance: "day",
              errorCode: "BROWSER_NOT_FOUND",
              errorMessage: "Chromium missing",
            },
      "fafa.installBrowser": () => {
        installed = true;
        return { status: "installed", browser: { available: true, source: "managed" } };
      },
    },
  });

  const view = await mount(await loadPanel(), { host, locale: "en" });
  await view.toggle({ label: "Export Document" });
  await view.press({ text: "Export" });
  assert.ok(view.find({ text: "Install Export Browser" }));

  await view.press({ text: "Install Export Browser" });
  assert.ok(view.find({ text: "Retry Export" }));

  await view.press({ text: "Retry Export" });
  assert.ok(view.find({ text: /first-post\.pdf/ }));
  assert.deepEqual(view.errors, []);
  assert.deepEqual(view.refusals, []);
  await view.unmount();
});

test("supports account creation and two-step account removal in the accounts tab", async () => {
  let state = buildState();
  const upserts: unknown[] = [];
  const removals: unknown[] = [];
  const host = mockHost({
    requests: {
      "fafa.state": () => state,
      "fafa.upsertAccount": (input) => {
        upserts.push(input);
        state = {
          ...state,
          accounts: {
            ...state.accounts,
            items: [
              ...state.accounts.items,
              {
                id: input.id,
                platform: "wechat",
                name: input.name,
                appId: input.appId,
                test: input.test,
                credentialConfigured: true,
              },
            ],
          },
        };
        return state;
      },
      "fafa.removeAccount": (input) => {
        removals.push(input);
        state = {
          ...state,
          accounts: {
            ...state.accounts,
            items: state.accounts.items.filter((item) => item.id !== input.accountId),
          },
        };
        return state;
      },
    },
  });

  const view = await mount(await loadPanel(), { host, locale: "en" });
  await view.select({ type: "Tabs" }, "accounts");
  await view.press({ text: "Add Account" });
  await view.type({ label: "Account ID" }, "sandbox");
  await view.type({ label: "Display Name" }, "Sandbox Account");
  await view.type({ label: "AppID" }, "wx999");
  await view.type({ label: "AppSecret" }, "secret-999");
  await view.press({ text: "Save" });
  assert.equal(upserts.length, 1);
  assert.ok(view.find({ text: "Sandbox Account" }));

  const removeButtons = view.findAll({ text: "Remove" });
  assert.equal(removeButtons.length, 2);
  await view.press(removeButtons[1]!);
  assert.equal(removals.length, 0);
  await view.press({ text: "Confirm Remove" });
  assert.equal(removals.length, 1);
  assert.deepEqual(view.errors, []);
  assert.deepEqual(view.warnings, []);
  assert.deepEqual(view.refusals, []);
  await view.unmount();
});
