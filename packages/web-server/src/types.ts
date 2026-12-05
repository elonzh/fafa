import type { LibraryStatusSummary } from "@fafa/config";
import type { ExportAppearance, ExportFormat } from "@fafa/exporter";

export interface WebDiagnosticSummary {
  code: string;
  severity: "error" | "warning" | "info";
  message: string;
  line?: number;
}

export interface WebArticleSummary {
  id: string;
  name: string;
  path: string;
}

export interface WebProjectDefaults {
  contentDirs: string[];
  theme: string;
  codeTheme: string;
  imageCaption: string;
  author?: string;
}

export interface WebLibrarySnapshot {
  library: LibraryStatusSummary;
  project: WebProjectDefaults;
  articles: WebArticleSummary[];
}

export interface WebPresetOption {
  id: string;
  name: string;
  description?: string;
}

export interface WebPresetsPayload {
  themes: WebPresetOption[];
  codeThemes: WebPresetOption[];
  imageCaptions: WebPresetOption[];
}

export interface WebPreviewPayload {
  libraryId: string;
  articlePath: string;
  articleId: string;
  title: string;
  author?: string;
  summary?: string;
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
  overrides: {
    theme?: string;
    codeTheme?: string;
    imageCaption?: string;
  };
  diagnostics: WebDiagnosticSummary[];
  previewHtml: string;
  wechatHtml: string;
  renderedAt: string;
  cached: boolean;
}

export interface WebCheckPayload {
  libraryId: string;
  articlePath: string;
  articleId: string;
  title: string;
  buildHash: string;
  ok: boolean;
  errorCount: number;
  warningCount: number;
  diagnostics: WebDiagnosticSummary[];
}

export interface WebExportPayload {
  status: "exported" | "missingBrowser";
  format: ExportFormat;
  appearance: ExportAppearance;
  filename?: string;
  outputPath?: string;
  mimeType?: string;
  bytesLength?: number;
  buildHash?: string;
  contentBase64?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface WebBrowserStatusPayload {
  available: boolean;
  source: string;
  executablePath?: string;
  channel?: string;
}

export interface WebDraftPlanPayload {
  libraryId: string;
  articlePath: string;
  articleId: string;
  accountId: string;
  accountName: string;
  buildHash: string;
  action: "create" | "update";
  uploads: number;
  reusedUploads: number;
  diagnostics: WebDiagnosticSummary[];
}

export interface WebDraftPushPayload {
  operationId: string;
  articleId: string;
  accountId: string;
  mediaId: string;
  buildHash: string;
  action: "created" | "updated";
  deliveredAt: string;
}

export interface WebAccountSummary {
  id: string;
  platform: "wechat";
  name: string;
  appId: string;
  test: boolean;
  credentialConfigured: true;
}

export interface WebOperationSummary {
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

export interface WebProbeAccountPayload {
  accountId: string;
  name: string;
  checkedAt: string;
  ok: boolean;
}

export type LibraryWatchEvent =
  | {
      type: "connected";
      libraryId: string;
      timestamp: string;
    }
  | {
      type: "config.changed";
      libraryId: string;
      timestamp: string;
    }
  | {
      type: "articles.changed";
      libraryId: string;
      paths: string[];
      timestamp: string;
    }
  | {
      type: "article.updated";
      libraryId: string;
      paths: string[];
      invalidateAll: boolean;
      timestamp: string;
    }
  | {
      type: "library.removed";
      libraryId: string;
      timestamp: string;
    };

export interface DaemonStateRecord {
  version: 1;
  pid: number;
  host: string;
  port: number;
  startedAt: string;
  appVersion: string;
}
