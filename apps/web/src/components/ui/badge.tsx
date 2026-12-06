import { type VariantProps, cva } from "class-variance-authority";
import type * as React from "react";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center justify-center gap-1 rounded-md border px-2 py-0.5 text-[11px] leading-4 font-medium w-fit whitespace-nowrap shrink-0 transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        accent: "border-brand/25 bg-brand-subtle text-brand-foreground",
        secondary: "border-border bg-surface-subtle text-secondary-foreground",
        outline: "border-border bg-transparent text-muted-foreground",
        success: "border-status-ok-border bg-status-ok-bg text-status-ok-fg",
        warning: "border-status-warn-border bg-status-warn-bg text-status-warn-fg",
        destructive: "border-status-err-border bg-status-err-bg text-status-err-fg",
      },
    },
    defaultVariants: {
      variant: "secondary",
    },
  },
);

function Badge({
  className,
  variant,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
