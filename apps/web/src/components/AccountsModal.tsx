import { useState } from "react";
import { api } from "../api";
import type { WebTranslator } from "../i18n";
import type { AccountSummary } from "../types";
import { ModalShell } from "./ModalShell";

interface AccountsModalProps {
  t: WebTranslator;
  accounts: { defaultAccount: string | null; items: AccountSummary[] };
  onClose: () => void;
  onAccountsUpdated: (next: { defaultAccount: string | null; items: AccountSummary[] }) => void;
}

interface FormState {
  mode: "add" | "edit";
  id: string;
  name: string;
  appId: string;
  appSecret: string;
  test: boolean;
}

export function AccountsModal({ t, accounts, onClose, onAccountsUpdated }: AccountsModalProps) {
  const [form, setForm] = useState<FormState | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  function openAdd() {
    setForm({ mode: "add", id: "", name: "", appId: "", appSecret: "", test: false });
    setConfirmRemoveId(null);
    setNotice(null);
  }

  function openEdit(account: AccountSummary) {
    setForm({
      mode: "edit",
      id: account.id,
      name: account.name,
      appId: account.appId,
      appSecret: "",
      test: account.test,
    });
    setConfirmRemoveId(null);
    setNotice(null);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    setNotice(null);
    try {
      const updated = await api.upsertAccount({
        id: form.id.trim(),
        name: form.name.trim(),
        appId: form.appId.trim(),
        ...(form.appSecret.trim() ? { appSecret: form.appSecret.trim() } : {}),
        test: form.test,
      });
      onAccountsUpdated(updated);
      setForm(null);
    } catch (err) {
      setNotice({ tone: "danger", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  async function handleProbe(accountId: string) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.probeAccount(accountId);
      setNotice({
        tone: "success",
        text: t("accounts.probeOk", { name: res.name, time: res.checkedAt }),
      });
    } catch (err) {
      setNotice({ tone: "danger", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(accountId: string) {
    setBusy(true);
    setNotice(null);
    try {
      const updated = await api.removeAccount(accountId);
      onAccountsUpdated(updated);
      setConfirmRemoveId(null);
    } catch (err) {
      setNotice({ tone: "danger", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell
      title={t("accounts.title")}
      closeLabel={t("common.close")}
      onClose={onClose}
      headerActions={
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={openAdd}>
          {t("accounts.add")}
        </button>
      }
    >
      <div className="modal-body">
        {notice ? <div className={`alert alert-${notice.tone}`}>{notice.text}</div> : null}

        {form ? (
          <form className="card form-stack" onSubmit={(e) => void handleSave(e)}>
            <label className="field">
              <span>{t("accounts.id")}</span>
              <input
                className="input"
                value={form.id}
                disabled={busy || form.mode === "edit"}
                placeholder={t("accounts.idPlaceholder")}
                onChange={(e) => setForm({ ...form, id: e.target.value })}
                required
              />
            </label>
            <label className="field">
              <span>{t("accounts.name")}</span>
              <input
                className="input"
                value={form.name}
                disabled={busy}
                placeholder={t("accounts.namePlaceholder")}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            </label>
            <label className="field">
              <span>{t("accounts.appId")}</span>
              <input
                className="input"
                value={form.appId}
                disabled={busy}
                onChange={(e) => setForm({ ...form, appId: e.target.value })}
                required
              />
            </label>
            <label className="field">
              <span>{t("accounts.appSecret")}</span>
              <input
                type="password"
                className="input"
                value={form.appSecret}
                disabled={busy}
                placeholder={
                  form.mode === "edit" ? t("accounts.appSecretKeep") : t("accounts.appSecretPlaceholder")
                }
                onChange={(e) => setForm({ ...form, appSecret: e.target.value })}
                required={form.mode === "add"}
              />
            </label>
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={form.test}
                disabled={busy}
                onChange={(e) => setForm({ ...form, test: e.target.checked })}
              />
              <span>{t("accounts.test")}</span>
            </label>
            <div className="inline-actions">
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                {t("accounts.save")}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy}
                onClick={() => setForm(null)}
              >
                {t("common.cancel")}
              </button>
            </div>
          </form>
        ) : null}

        {accounts.items.length === 0 ? (
          <div className="empty-inline">{t("accounts.empty")}</div>
        ) : (
          <div className="stack-sm">
            {accounts.items.map((account) => (
              <div key={account.id} className="card account-card">
                <div className="account-card-head">
                  <div>
                    <div className="account-name">{account.name}</div>
                    <div className="hint-text">
                      <code>{account.id}</code> · {account.appId}
                    </div>
                  </div>
                  <div className="inline-actions">
                    {accounts.defaultAccount === account.id ? (
                      <span className="pill">{t("accounts.default")}</span>
                    ) : null}
                    <span className={`pill ${account.test ? "pill-warning" : "pill-success"}`}>
                      {account.test ? t("accounts.test") : t("accounts.production")}
                    </span>
                  </div>
                </div>
                <div className="inline-actions">
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={busy}
                    onClick={() => void handleProbe(account.id)}
                  >
                    {t("accounts.probe")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={busy}
                    onClick={() => openEdit(account)}
                  >
                    {t("accounts.edit")}
                  </button>
                  {confirmRemoveId === account.id ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={busy}
                        onClick={() => void handleDelete(account.id)}
                      >
                        {t("accounts.confirmRemove")}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busy}
                        onClick={() => setConfirmRemoveId(null)}
                      >
                        {t("common.cancel")}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm btn-danger-text"
                      disabled={busy}
                      onClick={() => setConfirmRemoveId(account.id)}
                    >
                      {t("accounts.remove")}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalShell>
  );
}
