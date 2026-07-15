import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { DraftReceipt, Platform } from "@fafa/domain";

export interface AssetUploadRecord {
  accountId: string;
  hash: string;
  purpose: string;
  transformKey: string;
  mediaId: string;
  url: string;
  createdAt: string;
}

export interface OperationRecord {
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

interface DraftDeliveryRow {
  article_id: string;
  platform: string;
  account_id: string;
  media_id: string;
  build_hash: string;
  delivered_at: string;
}

interface AssetUploadRow {
  account_id: string;
  asset_hash: string;
  purpose: string;
  transform_key: string;
  media_id: string;
  url: string;
  created_at: string;
}

export class FafaDatabase {
  readonly database: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.database = new DatabaseSync(path);
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
    this.migrate();
  }

  close(): void {
    this.database.close();
  }

  private migrate(): void {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      );
    `);
    const row = this.database.prepare("SELECT MAX(version) AS version FROM schema_migrations").get() as {
      version: number | null;
    };
    if ((row.version ?? 0) < 1) {
      this.database.exec(`
        BEGIN;
        CREATE TABLE operations (
          id TEXT PRIMARY KEY,
          type TEXT NOT NULL,
          status TEXT NOT NULL,
          article_id TEXT,
          account_id TEXT,
          started_at TEXT NOT NULL,
          finished_at TEXT,
          error_code TEXT,
          error_message TEXT
        );
        CREATE TABLE draft_deliveries (
          article_id TEXT NOT NULL,
          platform TEXT NOT NULL,
          account_id TEXT NOT NULL,
          media_id TEXT NOT NULL,
          build_hash TEXT NOT NULL,
          delivered_at TEXT NOT NULL,
          PRIMARY KEY (article_id, platform, account_id)
        );
        CREATE TABLE asset_uploads (
          account_id TEXT NOT NULL,
          asset_hash TEXT NOT NULL,
          purpose TEXT NOT NULL,
          transform_key TEXT NOT NULL,
          media_id TEXT NOT NULL,
          url TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (account_id, asset_hash, purpose, transform_key)
        );
        INSERT INTO schema_migrations(version, applied_at) VALUES (1, datetime('now'));
        COMMIT;
      `);
    }
  }

  startOperation(record: Omit<OperationRecord, "status" | "startedAt">): OperationRecord {
    const operation: OperationRecord = {
      ...record,
      status: "running",
      startedAt: new Date().toISOString(),
    };
    this.database
      .prepare(
        `INSERT INTO operations(id, type, status, article_id, account_id, started_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        operation.id,
        operation.type,
        operation.status,
        operation.articleId ?? null,
        operation.accountId ?? null,
        operation.startedAt,
      );
    return operation;
  }

  finishOperation(id: string, error?: { code?: string; message: string }): void {
    this.database
      .prepare(
        `UPDATE operations
         SET status = ?, finished_at = ?, error_code = ?, error_message = ?
         WHERE id = ?`,
      )
      .run(
        error ? "failed" : "succeeded",
        new Date().toISOString(),
        error?.code ?? null,
        error?.message ?? null,
        id,
      );
  }

  listOperations(limit = 50): OperationRecord[] {
    const rows = this.database
      .prepare(
        `SELECT id, type, status, article_id, account_id, started_at, finished_at, error_code, error_message
         FROM operations ORDER BY started_at DESC LIMIT ?`,
      )
      .all(limit) as Array<Record<string, string | null>>;
    return rows.map((row) => ({
      id: row.id as string,
      type: row.type as string,
      status: row.status as OperationRecord["status"],
      startedAt: row.started_at as string,
      ...(row.article_id ? { articleId: row.article_id } : {}),
      ...(row.account_id ? { accountId: row.account_id } : {}),
      ...(row.finished_at ? { finishedAt: row.finished_at } : {}),
      ...(row.error_code ? { errorCode: row.error_code } : {}),
      ...(row.error_message ? { errorMessage: row.error_message } : {}),
    }));
  }

  getDraftDelivery(articleId: string, platform: Platform, accountId: string): DraftReceipt | undefined {
    const row = this.database
      .prepare(
        `SELECT article_id, platform, account_id, media_id, build_hash, delivered_at
         FROM draft_deliveries WHERE article_id = ? AND platform = ? AND account_id = ?`,
      )
      .get(articleId, platform, accountId) as DraftDeliveryRow | undefined;
    if (!row) return undefined;
    return {
      operationId: "stored",
      articleId: row.article_id,
      platform: row.platform as Platform,
      accountId: row.account_id,
      mediaId: row.media_id,
      buildHash: row.build_hash,
      deliveredAt: row.delivered_at,
      action: "updated",
    };
  }

  saveDraftDelivery(receipt: DraftReceipt): void {
    this.database
      .prepare(
        `INSERT INTO draft_deliveries(article_id, platform, account_id, media_id, build_hash, delivered_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(article_id, platform, account_id) DO UPDATE SET
           media_id = excluded.media_id,
           build_hash = excluded.build_hash,
           delivered_at = excluded.delivered_at`,
      )
      .run(
        receipt.articleId,
        receipt.platform,
        receipt.accountId,
        receipt.mediaId,
        receipt.buildHash,
        receipt.deliveredAt,
      );
  }

  getAssetUpload(
    accountId: string,
    hash: string,
    purpose: string,
    transformKey: string,
  ): AssetUploadRecord | undefined {
    const row = this.database
      .prepare(
        `SELECT account_id, asset_hash, purpose, transform_key, media_id, url, created_at
         FROM asset_uploads
         WHERE account_id = ? AND asset_hash = ? AND purpose = ? AND transform_key = ?`,
      )
      .get(accountId, hash, purpose, transformKey) as AssetUploadRow | undefined;
    if (!row) return undefined;
    return {
      accountId: row.account_id,
      hash: row.asset_hash,
      purpose: row.purpose,
      transformKey: row.transform_key,
      mediaId: row.media_id,
      url: row.url,
      createdAt: row.created_at,
    };
  }

  saveAssetUpload(record: AssetUploadRecord): void {
    this.database
      .prepare(
        `INSERT INTO asset_uploads(account_id, asset_hash, purpose, transform_key, media_id, url, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(account_id, asset_hash, purpose, transform_key) DO UPDATE SET
           media_id = excluded.media_id,
           url = excluded.url,
           created_at = excluded.created_at`,
      )
      .run(
        record.accountId,
        record.hash,
        record.purpose,
        record.transformKey,
        record.mediaId,
        record.url,
        record.createdAt,
      );
  }
}
