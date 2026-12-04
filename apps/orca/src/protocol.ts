export type OrcaExportFormat = "html" | "pdf" | "png";
export type OrcaExportAppearance = "day" | "night";

export interface OrcaArticleSummary {
  id: string;
  name: string;
  path: string;
}

export interface OrcaProjectSummary {
  root: string;
  workspaceId: string | null;
  name: string;
  contentDirs: string[];
  theme: string;
  codeTheme: string;
  imageCaption: string;
  articles: OrcaArticleSummary[];
}

export interface OrcaFocusedWorkspace {
  id: string | null;
  name: string;
  path: string | null;
  hasConfig: boolean;
}

export interface OrcaAccountSummary {
  id: string;
  platform: "wechat";
  name: string;
  appId: string;
  test: boolean;
  credentialConfigured: true;
}

export interface OrcaOperationSummary {
  id: string;
  type: string;
  status: "running" | "succeeded" | "failed";
  articleId?: string;
  accountId?: string;
  startedAt: string;
  finishedAt?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface OrcaDiagnosticSummary {
  code: string;
  severity: "error" | "warning" | "info";
  message: string;
  line?: number;
}

export interface OrcaPresetOption {
  id: string;
  name: string;
  description?: string;
}

export interface OrcaBrowserStatusSummary {
  available: boolean;
  source?: string;
  executablePath?: string;
  channel?: string;
}

export interface OrcaPluginSettingsSummary {
  cliPath: string;
  home: string;
  browserPath: string;
  operationLimit: number;
  autoRefreshPreview: boolean;
}

export interface OrcaWorkspaceState {
  focusedWorkspace: OrcaFocusedWorkspace | null;
  projects: OrcaProjectSummary[];
  activeProjectRoot: string | null;
  selectedArticlePath: string | null;
  accounts: {
    defaultAccount: string | null;
    items: OrcaAccountSummary[];
  };
  selectedAccountId: string | null;
  operations: OrcaOperationSummary[];
  presets: {
    themes: OrcaPresetOption[];
    codeThemes: OrcaPresetOption[];
    imageCaptions: OrcaPresetOption[];
  };
  browser: OrcaBrowserStatusSummary | null;
  settings: OrcaPluginSettingsSummary;
}

export interface OrcaCheckArticleResult {
  root: string;
  articlePath: string;
  articleId: string;
  title: string;
  buildHash: string;
  ok: boolean;
  errorCount: number;
  warningCount: number;
  diagnostics: OrcaDiagnosticSummary[];
}

export interface OrcaPreviewBuildResult {
  root: string;
  articlePath: string;
  articleId: string;
  title: string;
  buildHash: string;
  theme: {
    reference: string;
    name: string;
    description: string;
  };
  codeTheme: {
    id: string;
    name: string;
  };
  imageCaption: string;
  diagnostics: OrcaDiagnosticSummary[];
  inlineHtml?: string;
  chunkToken?: string;
  chunkCount?: number;
}

export interface OrcaDraftPlanResult {
  root: string;
  articlePath: string;
  articleId: string;
  accountId: string;
  accountName: string;
  buildHash: string;
  action: "create" | "update";
  uploads: number;
  reusedUploads: number;
  diagnostics: OrcaDiagnosticSummary[];
}

export interface OrcaDraftPushResult {
  operationId: string;
  articleId: string;
  accountId: string;
  mediaId: string;
  buildHash: string;
  action: "created" | "updated";
  deliveredAt: string;
}

export interface OrcaExportArticleResult {
  status: "exported" | "missingBrowser";
  format: OrcaExportFormat;
  appearance: OrcaExportAppearance;
  filename?: string;
  outputPath?: string;
  mimeType?: string;
  bytesLength?: number;
  buildHash?: string;
  inlineText?: string;
  inlineBase64?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface OrcaInstallBrowserResult {
  status: "installed";
  browser: OrcaBrowserStatusSummary;
}

export interface OrcaProbeAccountResult {
  accountId: string;
  name: string;
  checkedAt: string;
  ok: boolean;
}

export interface OrcaUpsertAccountInput {
  id: string;
  name: string;
  appId: string;
  appSecret?: string;
  test: boolean;
}

declare module "orca" {
  interface PluginRequests {
    "fafa.state": { input: { locale?: string }; output: OrcaWorkspaceState };
    "fafa.refresh": { input: { locale?: string }; output: OrcaWorkspaceState };
    "fafa.selectProject": { input: { root: string; locale?: string }; output: OrcaWorkspaceState };
    "fafa.selectArticle": {
      input: { root: string; articlePath: string; locale?: string };
      output: OrcaWorkspaceState;
    };
    "fafa.initLibrary": { input: { root?: string; locale?: string }; output: OrcaWorkspaceState };
    "fafa.openConfig": { input: { root?: string }; output: { opened: boolean; path: string } };
    "fafa.openArticle": {
      input: { root: string; articlePath: string };
      output: { opened: boolean; path: string };
    };
    "fafa.setProjectDefaults": {
      input: {
        root: string;
        theme?: string;
        codeTheme?: string;
        imageCaption?: string;
        locale?: string;
      };
      output: OrcaWorkspaceState;
    };
    "fafa.setArticleOption": {
      input: {
        root: string;
        articlePath: string;
        field: "theme" | "codeTheme" | "imageCaption";
        value: string;
        locale?: string;
      };
      output: OrcaPreviewBuildResult;
    };
    "fafa.checkArticle": {
      input: { root: string; articlePath: string };
      output: OrcaCheckArticleResult;
    };
    "fafa.previewBuild": {
      input: { root?: string; articlePath?: string; locale?: string };
      output: OrcaPreviewBuildResult | null;
    };
    "fafa.previewChunk": {
      input: { token: string; index: number };
      output: { chunk: string };
    };
    "fafa.exportArticle": {
      input: {
        root: string;
        articlePath: string;
        format: OrcaExportFormat;
        appearance: OrcaExportAppearance;
        returnInline?: boolean;
      };
      output: OrcaExportArticleResult;
    };
    "fafa.inspectBrowser": {
      output: OrcaBrowserStatusSummary;
    };
    "fafa.installBrowser": {
      output: OrcaInstallBrowserResult;
    };
    "fafa.planDraft": {
      input: { root: string; articlePath: string; accountId?: string };
      output: OrcaDraftPlanResult;
    };
    "fafa.pushDraft": {
      input: {
        root: string;
        articlePath: string;
        accountId?: string;
        expectedBuildHash: string;
        confirmed: boolean;
      };
      output: OrcaDraftPushResult;
    };
    "fafa.selectAccount": {
      input: { root: string; accountId: string; locale?: string };
      output: OrcaWorkspaceState;
    };
    "fafa.upsertAccount": {
      input: OrcaUpsertAccountInput & { locale?: string };
      output: OrcaWorkspaceState;
    };
    "fafa.removeAccount": {
      input: { accountId: string; confirmed: boolean; locale?: string };
      output: OrcaWorkspaceState;
    };
    "fafa.probeAccount": {
      input: { accountId: string };
      output: OrcaProbeAccountResult;
    };
  }

  interface PluginPanelEvents {
    "fafa.stateChanged": {
      activeProjectRoot: string | null;
      selectedArticlePath: string | null;
      reason: string;
    };
    "fafa.previewRequested": {
      root: string;
      articlePath: string;
    };
  }
}
