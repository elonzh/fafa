import { Activity, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { api } from "@/api";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { WebTranslator } from "@/i18n";
import type { AccountSummary } from "@/types";

interface AccountsModalProps {
  open: boolean;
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

export function AccountsModal({ open, t, accounts, onClose, onAccountsUpdated }: AccountsModalProps) {
  const [form, setForm] = useState<FormState | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AccountSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "destructive"; text: string } | null>(null);

  function openAdd() {
    setForm({ mode: "add", id: "", name: "", appId: "", appSecret: "", test: false });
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
    setNotice(null);
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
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
      setNotice({ tone: "destructive", text: err instanceof Error ? err.message : String(err) });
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
      setNotice({ tone: "destructive", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!pendingDelete) return;
    setBusy(true);
    setNotice(null);
    try {
      const updated = await api.removeAccount(pendingDelete.id);
      onAccountsUpdated(updated);
      setPendingDelete(null);
    } catch (err) {
      setNotice({ tone: "destructive", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  const dialogTitle = form
    ? form.mode === "edit"
      ? t("accounts.editTitle")
      : t("accounts.add")
    : t("accounts.title");

  return (
    <>
      <Dialog
        open={open}
        title={dialogTitle}
        {...(form?.mode === "edit" ? { subtitle: form.id } : {})}
        closeLabel={t("common.close")}
        size="md"
        bodyClassName={form ? "px-5 py-4" : "p-0"}
        onClose={() => {
          setForm(null);
          onClose();
        }}
        footer={
          form ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setForm(null);
                  setNotice(null);
                }}
              >
                {t("common.cancel")}
              </Button>
              <Button type="submit" form="fafa-account-form" variant="default" size="sm" disabled={busy}>
                {t("accounts.save")}
              </Button>
            </>
          ) : (
            <Button type="button" variant="default" size="sm" disabled={busy} onClick={openAdd}>
              <Plus className="size-3.5" />
              <span>{t("accounts.add")}</span>
            </Button>
          )
        }
      >
        {notice ? (
          <div className={form ? "mb-4" : "px-5 pt-4"}>
            <Alert variant={notice.tone} onDismiss={() => setNotice(null)} dismissLabel={t("common.close")}>
              {notice.text}
            </Alert>
          </div>
        ) : null}

        {form ? (
          <form
            id="fafa-account-form"
            onSubmit={(e) => void handleSave(e)}
            className="space-y-3.5 animate-panel-reveal"
          >
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Field label={t("accounts.id")} htmlFor="account-id-input" required>
                <Input
                  id="account-id-input"
                  value={form.id}
                  disabled={busy || form.mode === "edit"}
                  placeholder={t("accounts.idPlaceholder")}
                  onChange={(e) => setForm({ ...form, id: e.target.value })}
                  required
                  className="font-mono text-xs"
                />
              </Field>
              <Field label={t("accounts.name")} htmlFor="account-name-input" required>
                <Input
                  id="account-name-input"
                  value={form.name}
                  disabled={busy}
                  placeholder={t("accounts.namePlaceholder")}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                />
              </Field>
            </div>

            <Field label={t("accounts.appId")} htmlFor="account-appid-input" required>
              <Input
                id="account-appid-input"
                value={form.appId}
                disabled={busy}
                onChange={(e) => setForm({ ...form, appId: e.target.value })}
                required
                className="font-mono text-xs"
              />
            </Field>

            <Field
              label={t("accounts.appSecret")}
              htmlFor="account-secret-input"
              required={form.mode === "add"}
            >
              <Input
                id="account-secret-input"
                type="password"
                value={form.appSecret}
                disabled={busy}
                placeholder={
                  form.mode === "edit" ? t("accounts.appSecretKeep") : t("accounts.appSecretPlaceholder")
                }
                onChange={(e) => setForm({ ...form, appSecret: e.target.value })}
                required={form.mode === "add"}
                className="font-mono text-xs"
              />
            </Field>

            <div className="flex items-center justify-between pt-1">
              <label
                htmlFor="account-test-switch"
                className="cursor-pointer text-xs font-medium text-foreground"
              >
                {t("accounts.test")}
              </label>
              <Switch
                id="account-test-switch"
                checked={form.test}
                disabled={busy}
                onCheckedChange={(checked) => setForm({ ...form, test: checked })}
              />
            </div>
          </form>
        ) : accounts.items.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
            <div className="mb-2.5 flex size-9 items-center justify-center rounded-lg border border-border bg-surface-subtle text-muted-foreground">
              <ShieldCheck className="size-4" />
            </div>
            <p className="text-xs text-muted-foreground">{t("accounts.empty")}</p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {accounts.items.map((account) => (
              <li
                key={account.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-surface-subtle/50"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-[13px] font-semibold text-foreground">{account.name}</span>
                    {accounts.defaultAccount === account.id ? (
                      <Badge variant="accent">{t("accounts.default")}</Badge>
                    ) : null}
                    <Badge variant={account.test ? "warning" : "success"}>
                      {account.test ? t("accounts.test") : t("accounts.production")}
                    </Badge>
                  </div>
                  <div className="truncate font-mono text-[11px] text-muted-foreground">
                    {account.id} · {account.appId}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={busy}
                    onClick={() => void handleProbe(account.id)}
                  >
                    <Activity className="size-3" />
                    <span>{t("accounts.probe")}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={busy}
                    aria-label={`${t("accounts.edit")} ${account.name}`}
                    title={t("accounts.edit")}
                    onClick={() => openEdit(account)}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={busy}
                    aria-label={`${t("accounts.remove")} ${account.name}`}
                    title={t("accounts.remove")}
                    onClick={() => setPendingDelete(account)}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Dialog>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={t("accounts.confirmRemove")}
        description={pendingDelete ? t("accounts.removeDescription", { name: pendingDelete.name }) : ""}
        confirmLabel={t("accounts.confirmRemove")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        pending={busy}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setPendingDelete(null)}
      />
    </>
  );
}
