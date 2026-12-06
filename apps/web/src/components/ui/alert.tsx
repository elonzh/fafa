import { type VariantProps, cva } from "class-variance-authority";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import type * as React from "react";
import { cn } from "@/lib/utils";

const alertVariants = cva(
  "flex items-start gap-2.5 rounded-[10px] border px-3.5 py-2.5 text-xs leading-relaxed animate-panel-reveal",
  {
    variants: {
      variant: {
        default: "border-border bg-card text-foreground",
        success: "border-status-ok-border bg-status-ok-bg text-status-ok-fg",
        warning: "border-status-warn-border bg-status-warn-bg text-status-warn-fg",
        destructive: "border-status-err-border bg-status-err-bg text-status-err-fg",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

const ALERT_ICONS = {
  default: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  destructive: AlertCircle,
};

function Alert({
  className,
  variant = "default",
  children,
  onDismiss,
  dismissLabel,
}: React.ComponentProps<"div"> &
  VariantProps<typeof alertVariants> & {
    onDismiss?: () => void;
    dismissLabel?: string;
  }) {
  const Icon = ALERT_ICONS[variant ?? "default"];
  return (
    <div className={cn(alertVariants({ variant }), className)}>
      <Icon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1.5">{children}</div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={dismissLabel ?? "Close"}
          className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded opacity-70 transition-opacity hover:opacity-100"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

export { Alert };
