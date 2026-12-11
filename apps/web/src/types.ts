export type ExportFormat = "html" | "pdf" | "png";
export type ExportAppearance = "day" | "night";
export type PreviewDevice = "desktop" | "mobile";

export interface LibrarySummary {
  id: string;
  name: string;
  root: string;
  addedAt: string;
  lastOpenedAt?: string;
  exists: boolean;
  hasConfig: boolean;
}

export interface ArticleSummary {
  id: string;
  name: string;
  path: string;
}

export interface ProjectDefaults {
  contentDirs: string[];
  theme: string;
  codeTheme: string;
  imageCaption: string;
  author?: string;
}

export interface LibrarySnapshot {
  library: LibrarySummary;
  project: ProjectDefaults;
  articles: ArticleSummary[];
}

export interface PresetOption {
  id: string;
  name: string;
  description?: string;
}

export interface PresetsData {
  themes: PresetOption[];
  codeThemes: PresetOption[];
  imageCaptions: PresetOption[];
}

export interface AccountSummary {
  id: string;
  platform: "wechat";
  name: string;
  appId: string;
  test: boolean;
  credentialConfigured: true;
}

export interface DiagnosticSummary {
  code: string;
  severity: "error" | "warning" | "info";
  message: string;
  line?: number;
}

export interface PreviewData {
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
  diagnostics: DiagnosticSummary[];
  previewHtml: string;
  wechatHtml: string;
  renderedAt: string;
  cached: boolean;
}

export interface CheckData {
  libraryId: string;
  articlePath: string;
  articleId: string;
  title: string;
  buildHash: string;
  ok: boolean;
  errorCount: number;
  warningCount: number;
  diagnostics: DiagnosticSummary[];
}

export interface ExportData {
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

export interface DraftPlanData {
  libraryId: string;
  articlePath: string;
  articleId: string;
  accountId: string;
  appId: string;
  accountName: string;
  buildHash: string;
  action: "create" | "update";
  uploads: number;
  reusedUploads: number;
  diagnostics: DiagnosticSummary[];
}

export interface DraftPushData {
  operationId: string;
  articleId: string;
  accountId: string;
  mediaId: string;
  buildHash: string;
  action: "created" | "updated";
  deliveredAt: string;
}

export interface OperationSummary {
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

export interface DirectoryBrowseResult {
  currentPath: string;
  parentPath: string | null;
  homePath: string;
  hasConfig: boolean;
  entries: {
    name: string;
    path: string;
    hasConfig: boolean;
  }[];
}

export interface BootstrapData {
  version: string;
  locale: string;
  home: string;
  lastActiveLibraryId: string | null;
  libraries: LibrarySummary[];
  accounts: {
    defaultAccount: string | null;
    items: AccountSummary[];
  };
  presets: PresetsData;
}

export type WatchEvent =
  | { type: "connected"; libraryId: string; timestamp: string }
  | { type: "config.changed"; libraryId: string; timestamp: string }
  | { type: "articles.changed"; libraryId: string; paths: string[]; timestamp: string }
  | {
      type: "article.updated";
      libraryId: string;
      paths: string[];
      invalidateAll: boolean;
      timestamp: string;
    }
  | { type: "library.removed"; libraryId: string; timestamp: string };
