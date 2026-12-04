import { defineCheck } from "orca/testing";
import type { OrcaWorkspaceState } from "../protocol.ts";

const sampleState: OrcaWorkspaceState = {
  focusedWorkspace: {
    id: "ws-sample",
    name: "sample-vault",
    path: "/tmp/sample-vault",
    hasConfig: true,
  },
  projects: [
    {
      root: "/tmp/sample-vault",
      workspaceId: "ws-sample",
      name: "sample-vault",
      contentDirs: ["."],
      theme: "default",
      codeTheme: "github-light",
      imageCaption: "none",
      articles: [
        {
          id: "hello-fafa",
          name: "Hello FaFa",
          path: "articles/hello-fafa.md",
        },
      ],
    },
  ],
  activeProjectRoot: "/tmp/sample-vault",
  selectedArticlePath: "articles/hello-fafa.md",
  accounts: {
    defaultAccount: "main",
    items: [
      {
        id: "main",
        platform: "wechat",
        name: "Main Official Account",
        appId: "wx1234567890",
        test: false,
        credentialConfigured: true,
      },
    ],
  },
  selectedAccountId: "main",
  operations: [
    {
      id: "op-1",
      type: "wechat.draft.push",
      status: "succeeded",
      articleId: "hello-fafa",
      accountId: "main",
      startedAt: "2026-07-01T08:00:00.000Z",
      finishedAt: "2026-07-01T08:00:03.000Z",
    },
  ],
  presets: {
    themes: [
      { id: "default", name: "Default", description: "Default WeChat theme" },
      { id: "elegant", name: "Elegant", description: "Elegant theme" },
    ],
    codeThemes: [{ id: "github-light", name: "GitHub Light" }],
    imageCaptions: [
      { id: "none", name: "None" },
      { id: "alt", name: "Alt Text" },
    ],
  },
  browser: {
    available: true,
    source: "managed",
  },
  settings: {
    cliPath: "",
    home: "/tmp/.fafa",
    browserPath: "",
    operationLimit: 50,
    autoRefreshPreview: true,
  },
};

export default defineCheck({
  empty: {
    requests: {
      "fafa.state": () => ({
        ...sampleState,
        focusedWorkspace: {
          id: "ws-empty",
          name: "notes",
          path: "/tmp/notes",
          hasConfig: false,
        },
        projects: [],
        activeProjectRoot: null,
        selectedArticlePath: null,
        operations: [],
      }),
    },
  },
  loaded: {
    requests: {
      "fafa.state": () => sampleState,
    },
  },
});
