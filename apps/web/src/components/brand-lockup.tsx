import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cn("size-5 shrink-0", className)}>
      <rect x="3.25" y="2.75" width="17.5" height="18.5" rx="3" stroke="currentColor" strokeWidth="1.75" />
      <path d="M7.5 8h9M7.5 12h6.5M7.5 16h4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <circle cx="15.75" cy="16" r="2" fill="var(--brand)" />
    </svg>
  );
}

export function BrandLockup({ label, className }: { label: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 select-none", className)}>
      <BrandMark className="text-foreground" />
      <span className="text-[15px] leading-none font-semibold tracking-[-0.02em] text-foreground">
        {label}
      </span>
    </span>
  );
}
