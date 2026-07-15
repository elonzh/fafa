export type Platform = "wechat";

export type DiagnosticSeverity = "error" | "warning" | "info";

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

export interface PlatformVariant {
  platform: Platform;
  accountId: string;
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
}

export type AssetOrigin = "article" | "shared" | "remote";
export type AssetPurpose = "inline" | "cover";

export interface AssetReference {
  id: string;
  source: string;
  origin: AssetOrigin;
  purpose: AssetPurpose;
  alt?: string;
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
  accountId: string;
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

export type FafaErrorCode =
  | "PROJECT_NOT_FOUND"
  | "CONFIG_INVALID"
  | "ARTICLE_NOT_FOUND"
  | "PLATFORM_VARIANT_NOT_FOUND"
  | "PLATFORM_VARIANT_AMBIGUOUS"
  | "CHECK_FAILED"
  | "ASSET_INVALID"
  | "CREDENTIAL_MISSING"
  | "WECHAT_API_ERROR"
  | "STALE_BUILD"
  | "DELIVERY_FAILED";

export class FafaError extends Error {
  readonly code: FafaErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(code: FafaErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "FafaError";
    this.code = code;
    this.details = details;
  }
}

export function hasErrors(diagnostics: Diagnostic[]): boolean {
  return diagnostics.some((diagnostic) => diagnostic.severity === "error");
}
