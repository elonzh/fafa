export type Platform = "wechat";

export type DiagnosticSeverity = "error" | "warning" | "info";

export const IMAGE_CAPTION_MODES = [
  "title-first",
  "alt-first",
  "title-only",
  "alt-only",
  "filename",
  "none",
] as const;

export type ImageCaptionMode = (typeof IMAGE_CAPTION_MODES)[number];

export const WECHAT_MINIPROGRAM_APPID_PATTERN = /^wx[a-zA-Z0-9]{16}$/;
export const MINIPROGRAM_ALIAS_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

export type MiniProgramServiceType = 0 | 1 | 2;

export interface MiniProgramProfile {
  appId: string;
  nickname?: string;
  path?: string;
  fallbackUrl?: string;
  serviceType?: MiniProgramServiceType;
}

export type MiniProgramRegistry = Record<string, MiniProgramProfile>;

export interface SourceLocation {
  file: string;
  line?: number;
  column?: number;
}

export interface Diagnostic {
  code: string;
  severity: DiagnosticSeverity;
  message: string;
  location?: SourceLocation;
  hint?: string;
}

export interface SourceManuscript {
  id: string;
  projectRoot: string;
  articleDir: string;
  sourcePath: string;
  markdown: string;
  frontmatter: Record<string, unknown>;
}

export interface ArticleMetadata {
  title: string;
  author?: string;
  cover?: string;
  summary?: string;
  sourceUrl?: string;
  comments: {
    open: boolean;
    fansOnly: boolean;
  };
  theme?: string;
  codeTheme?: string;
  imageCaption?: ImageCaptionMode;
}

export type AssetOrigin = "article" | "shared" | "remote";
export type AssetPurpose = "inline" | "cover";

export interface AssetReference {
  id: string;
  source: string;
  origin: AssetOrigin;
  purpose: AssetPurpose;
  alt?: string;
  title?: string;
  filename?: string;
  resolvedPath?: string;
  remoteUrl?: string;
}

export interface ResolvedAsset extends AssetReference {
  hash: string;
  mimeType: string;
  bytes: Uint8Array;
  filename: string;
  transformKey: string;
}

export interface RenderArtifact {
  articleId: string;
  platform: Platform;
  html: string;
  buildHash: string;
  assets: AssetReference[];
  diagnostics: Diagnostic[];
  generatedAt: string;
}

export interface DraftReceipt {
  operationId: string;
  articleId: string;
  accountId: string;
  platform: Platform;
  mediaId: string;
  buildHash: string;
  action: "created" | "updated";
  deliveredAt: string;
}

export type FaFaErrorCode =
  | "PROJECT_NOT_FOUND"
  | "CONFIG_INVALID"
  | "ARTICLE_NOT_FOUND"
  | "CHECK_FAILED"
  | "ASSET_INVALID"
  | "CREDENTIAL_MISSING"
  | "WECHAT_API_ERROR"
  | "STALE_BUILD"
  | "DELIVERY_FAILED"
  | "BROWSER_NOT_FOUND"
  | "BROWSER_INSTALL_FAILED"
  | "EXPORT_FAILED";

export class FaFaError extends Error {
  readonly code: FaFaErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(code: FaFaErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "FaFaError";
    this.code = code;
    this.details = details;
  }
}

export function hasErrors(diagnostics: Diagnostic[]): boolean {
  return diagnostics.some((diagnostic) => diagnostic.severity === "error");
}
