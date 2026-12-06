import { useQuery } from "@tanstack/react-query";
import { History, Loader2, RefreshCw } from "lucide-react";
import { api } from "@/api";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import type { WebTranslator } from "@/i18n";

interface OperationsModalProps {
  open: boolean;
  t: WebTranslator;
  libraryId: string;
  libraryName: string;
  onClose: () => void;
}

export function OperationsModal({ open, t, libraryId, libraryName, onClose }: OperationsModalProps) {
  const operationsQuery = useQuery({
    queryKey: ["library", libraryId, "operations"],
    queryFn: () => api.listOperations(libraryId, 50),
    enabled: open && Boolean(libraryId),
  });

  const operations = operationsQuery.data?.operations ?? [];

  return (
    <Dialog
      open={open}
      title={t("operations.title")}
      subtitle={libraryName}
      closeLabel={t("common.close")}
      size="md"
      onClose={onClose}
      footer={
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={operationsQuery.isFetching}
          onClick={() => void operationsQuery.refetch()}
        >
          <RefreshCw className={operationsQuery.isFetching ? "size-3.5 animate-spin" : "size-3.5"} />
          <span>{t("nav.refresh")}</span>
        </Button>
      }
    >
      {operationsQuery.error ? (
        <Alert variant="destructive">
          {operationsQuery.error instanceof Error
            ? operationsQuery.error.message
            : String(operationsQuery.error)}
        </Alert>
      ) : operationsQuery.isPending ? (
        <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          <span>{t("common.loading")}</span>
        </div>
      ) : operations.length === 0 ? (
        <EmptyState icon={<History className="size-4" />} title={t("operations.empty")} />
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-[10px] border border-border bg-card">
          {operations.map((op) => {
            const badgeVariant =
              op.status === "succeeded" ? "success" : op.status === "failed" ? "destructive" : "warning";
            const statusLabel =
              op.status === "succeeded"
                ? t("operations.succeeded")
                : op.status === "failed"
                  ? t("operations.failed")
                  : t("operations.running");
            return (
              <li key={op.id} className="space-y-1.5 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge variant={badgeVariant}>{statusLabel}</Badge>
                    <span className="font-mono text-xs font-medium text-foreground">{op.type}</span>
                  </div>
                  <time className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {new Date(op.startedAt).toLocaleString()}
                  </time>
                </div>
                {op.articleId || op.accountId ? (
                  <div className="truncate font-mono text-[11px] text-muted-foreground">
                    {[op.articleId, op.accountId].filter(Boolean).join(" · ")}
                  </div>
                ) : null}
                {op.errorMessage ? (
                  <Alert variant="destructive">
                    {op.errorCode ? `[${op.errorCode}] ` : ""}
                    {op.errorMessage}
                  </Alert>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}
