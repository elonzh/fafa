import { useEffect, useState } from "react";
import { api } from "../api";
import type { WebTranslator } from "../i18n";
import type { OperationSummary } from "../types";
import { ModalShell } from "./ModalShell";

interface OperationsModalProps {
  t: WebTranslator;
  libraryId: string;
  libraryName: string;
  onClose: () => void;
}

export function OperationsModal({ t, libraryId, libraryName, onClose }: OperationsModalProps) {
  const [operations, setOperations] = useState<OperationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .listOperations(libraryId, 50)
      .then((res) => {
        if (!cancelled) setOperations(res.operations);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [libraryId]);

  return (
    <ModalShell
      title={`${t("operations.title")} · ${libraryName}`}
      closeLabel={t("common.close")}
      onClose={onClose}
    >
      <div className="modal-body">
        {error ? <div className="alert alert-danger">{error}</div> : null}
        {loading ? (
          <div className="empty-inline">{t("common.loading")}</div>
        ) : operations.length === 0 ? (
          <div className="empty-inline">{t("operations.empty")}</div>
        ) : (
          <div className="stack-sm">
            {operations.map((op) => {
              const statusTone =
                op.status === "succeeded"
                  ? "pill-success"
                  : op.status === "failed"
                    ? "pill-danger"
                    : "pill-warning";
              const statusLabel =
                op.status === "succeeded"
                  ? t("operations.succeeded")
                  : op.status === "failed"
                    ? t("operations.failed")
                    : t("operations.running");
              return (
                <div key={op.id} className="card op-card">
                  <div className="op-card-head">
                    <div className="inline-actions">
                      <span className={`pill ${statusTone}`}>{statusLabel}</span>
                      <strong>{op.type}</strong>
                    </div>
                    <span className="hint-text">{new Date(op.startedAt).toLocaleString()}</span>
                  </div>
                  {op.articleId || op.accountId ? (
                    <div className="hint-text">
                      {[op.articleId, op.accountId].filter(Boolean).join(" · ")}
                    </div>
                  ) : null}
                  {op.errorMessage ? (
                    <div className="alert alert-danger">
                      {op.errorCode ? `[${op.errorCode}] ` : ""}
                      {op.errorMessage}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </ModalShell>
  );
}
