import { AlertTriangle, X } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  closeLabel,
  variant = "destructive",
  pending = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel: string;
  closeLabel: string;
  variant?: "destructive" | "default";
  pending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, pending, onCancel]);

  if (!open) return null;

  return (
    <dialog
      open
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 m-0 flex h-dvh w-screen max-w-none items-center justify-center border-0 bg-transparent p-4 text-foreground"
    >
      <button
        type="button"
        aria-label={closeLabel}
        onClick={() => {
          if (!pending) onCancel();
        }}
        className="fixed inset-0 cursor-default bg-black/45"
      />
      <div className="relative z-10 w-full max-w-sm rounded-xl border border-border bg-card text-card-foreground shadow-[0_18px_40px_-14px_rgba(0,0,0,0.28)] animate-panel-reveal">
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
          <div className="flex items-start gap-2.5">
            {variant === "destructive" ? (
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
            ) : null}
            <div className="space-y-1">
              <h2 className="text-sm font-semibold tracking-[-0.01em] text-foreground">{title}</h2>
              {description ? (
                <p className="text-xs leading-relaxed text-muted-foreground text-pretty">{description}</p>
              ) : null}
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onCancel}
            disabled={pending}
            aria-label={closeLabel}
          >
            <X className="size-4" />
          </Button>
        </div>

        <div className="flex items-center justify-end gap-2 rounded-b-xl border-t border-border bg-surface-subtle/60 px-5 py-3">
          <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={pending}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={variant === "destructive" ? "destructive" : "default"}
            size="sm"
            onClick={onConfirm}
            disabled={pending}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
