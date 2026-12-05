import { useState } from "react";
import { api } from "../api";
import type { WebTranslator } from "../i18n";

interface UnlockScreenProps {
  t: WebTranslator;
  onUnlocked: () => void;
}

export function UnlockScreen({ t, onUnlocked }: UnlockScreenProps) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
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
    <main className="unlock-page">
      <div className="unlock-card">
        <div className="unlock-brand">
          <img src="/icon.svg" alt="" width={40} height={40} />
          <div>
            <h1>{t("unlock.title")}</h1>
            <p className="hint-text">{t("app.subtitle")}</p>
          </div>
        </div>
        <p className="unlock-desc">{t("unlock.description")}</p>
        <div className="unlock-command">
          <div className="hint-text">{t("unlock.cliHint")}</div>
          <pre>
            <code>fafa ui</code>
          </pre>
        </div>
        <form className="form-stack" onSubmit={(e) => void handleSubmit(e)}>
          <label className="field">
            <span>{t("unlock.orToken")}</span>
            <input
              type="password"
              className="input"
              value={token}
              disabled={busy}
              placeholder={t("unlock.tokenPlaceholder")}
              onChange={(e) => setToken(e.target.value)}
            />
          </label>
          {error ? <div className="alert alert-danger">{error}</div> : null}
          <button type="submit" className="btn btn-primary" disabled={busy || !token.trim()}>
            {t("unlock.submit")}
          </button>
        </form>
      </div>
    </main>
  );
}
