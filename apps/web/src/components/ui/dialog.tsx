import { X } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function Dialog({
  open,
  title,
  subtitle,
  closeLabel,
  onClose,
  size = "lg",
  bodyClassName,
  footer,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  closeLabel: string;
  onClose: () => void;
  size?: "sm" | "md" | "lg";
  bodyClassName?: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const widthClass = size === "sm" ? "max-w-sm" : size === "md" ? "max-w-lg" : "max-w-2xl";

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
        onClick={onClose}
        className="fixed inset-0 cursor-default bg-black/45"
      />
      <div
        className={cn(
          "relative z-10 flex max-h-[86dvh] w-full flex-col rounded-xl border border-border bg-card text-card-foreground shadow-[0_18px_40px_-14px_rgba(0,0,0,0.28)] animate-panel-reveal",
          widthClass,
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0 space-y-0.5">
            <h2 className="truncate text-[15px] font-semibold tracking-[-0.015em] text-foreground">
              {title}
            </h2>
            {subtitle ? (
              <p className="truncate font-mono text-[11px] text-muted-foreground">{subtitle}</p>
            ) : null}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label={closeLabel}
            className="-mt-1 -mr-1.5"
          >
            <X className="size-4" />
          </Button>
        </div>

        <div className={cn("min-h-0 flex-1 overflow-y-auto", bodyClassName ?? "px-5 py-4")}>{children}</div>

        {footer ? (
          <div className="flex shrink-0 items-center justify-end gap-2 rounded-b-xl border-t border-border bg-surface-subtle/60 px-5 py-3">
            {footer}
          </div>
        ) : null}
      </div>
    </dialog>
  );
}
