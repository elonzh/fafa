import { Check, Copy, Eye, EyeOff, Languages, ShieldCheck, Terminal } from "lucide-react";
import { type FormEvent, useState } from "react";
import { api } from "@/api";
import { BrandLockup } from "@/components/brand-lockup";
import { QuickThemeButton } from "@/components/theme-toggle";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { WebTranslator } from "@/i18n";

interface UnlockScreenProps {
  t: WebTranslator;
  localeLabel: string;
  onToggleLocale: () => void;
  onUnlocked: () => void;
}

export function UnlockScreen({ t, localeLabel, onToggleLocale, onUnlocked }: UnlockScreenProps) {
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCopyCommand() {
    try {
      await navigator.clipboard.writeText("fafa ui");
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted contexts.
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!token.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api.unlock(token.trim());
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border bg-card px-4">
        <BrandLockup label={t("app.name")} />
        <div className="flex items-center gap-2">
          <QuickThemeButton t={t} />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onToggleLocale}
            aria-label={t("nav.language")}
          >
            <Languages className="size-3.5" />
            <span>{localeLabel}</span>
          </Button>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm rounded-xl border border-border bg-card">
          <div className="space-y-1.5 border-b border-border px-6 py-5">
            <div className="flex items-center gap-2 text-foreground">
              <ShieldCheck className="size-4 text-brand" aria-hidden="true" />
              <h1 className="text-base font-semibold tracking-[-0.015em]">{t("unlock.title")}</h1>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground text-pretty">
              {t("unlock.description")}
            </p>
            <div className="pt-1 font-mono text-[11px] text-muted-foreground">
              {typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:47890"}
            </div>
          </div>

          <div className="space-y-5 p-6">
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <Terminal className="size-3.5 text-muted-foreground" aria-hidden="true" />
                <span>{t("unlock.cliHint")}</span>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-code-bg px-3 py-2">
                <code className="font-mono text-xs text-foreground select-all">fafa ui</code>
                <Button type="button" variant="ghost" size="xs" onClick={() => void handleCopyCommand()}>
                  {copiedCmd ? (
                    <>
                      <Check className="size-3 text-status-ok-fg" />
                      <span>{t("unlock.commandCopied")}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3" />
                      <span>{t("unlock.copyCommand")}</span>
                    </>
                  )}
                </Button>
              </div>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <Field label={t("unlock.orToken")} htmlFor="fafa-unlock-token" hint={t("unlock.tokenHint")}>
                <div className="relative">
                  <Input
                    id="fafa-unlock-token"
                    type={showToken ? "text" : "password"}
                    value={token}
                    disabled={busy}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder={t("unlock.tokenPlaceholder")}
                    autoComplete="current-password"
                    className="pr-9 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken((prev) => !prev)}
                    aria-label={showToken ? t("unlock.hideToken") : t("unlock.showToken")}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {showToken ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                  </button>
                </div>
              </Field>
              {error ? <Alert variant="destructive">{error}</Alert> : null}
              <Button type="submit" disabled={busy || !token.trim()} className="w-full">
                {busy ? t("common.loading") : t("unlock.submit")}
              </Button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
