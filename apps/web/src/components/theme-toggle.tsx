import { Monitor, Moon, Sun } from "lucide-react";
import type { WebTranslator } from "@/i18n";
import { type ThemeMode, useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

export function ThemeSegmentedToggle({ t, className }: { t: WebTranslator; className?: string }) {
  const { theme, setTheme } = useTheme();

  const options: Array<{ mode: ThemeMode; label: string; icon: typeof Sun }> = [
    { mode: "light", label: t("theme.light"), icon: Sun },
    { mode: "system", label: t("theme.system"), icon: Monitor },
    { mode: "dark", label: t("theme.dark"), icon: Moon },
  ];

  return (
    <fieldset
      aria-label={t("theme.label")}
      className={cn("grid grid-cols-3 rounded-lg border border-border bg-background p-0.5", className)}
    >
      <legend className="sr-only">{t("theme.label")}</legend>
      {options.map(({ mode, label, icon: Icon }) => {
        const active = theme === mode;
        return (
          <button
            key={mode}
            type="button"
            aria-pressed={active}
            onClick={() => setTheme(mode)}
            className={cn(
              "inline-flex h-7 cursor-pointer items-center justify-center gap-1 rounded-md px-1.5 text-[11px] font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring",
              active
                ? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-border"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{label}</span>
          </button>
        );
      })}
    </fieldset>
  );
}
