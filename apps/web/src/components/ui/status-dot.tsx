import { cn } from "@/lib/utils";

export type StatusDotTone = "ok" | "warn" | "err" | "idle" | "loading";

const TONE_CLASSES: Record<StatusDotTone, string> = {
  ok: "bg-status-ok-dot",
  warn: "bg-status-warn-dot",
  err: "bg-status-err-dot",
  idle: "bg-muted-foreground/50",
  loading: "bg-status-warn-dot animate-pulse",
};

export function StatusDot({
  tone,
  size = "default",
  className,
}: {
  tone: StatusDotTone;
  size?: "default" | "sm";
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block shrink-0 rounded-full",
        size === "sm" ? "size-1.5" : "size-2",
        TONE_CLASSES[tone],
        className,
      )}
    />
  );
}
