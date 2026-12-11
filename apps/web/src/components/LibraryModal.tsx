import { ArrowUp, Check, Folder, FolderCheck, FolderPlus, Home, Loader2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/api";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { WebTranslator } from "@/i18n";
import { cn } from "@/lib/utils";
import type { DirectoryBrowseResult, LibrarySummary } from "@/types";

interface LibraryModalProps {
  open: boolean;
  t: WebTranslator;
  libraries: LibrarySummary[];
  activeLibraryId: string | null;
  onClose: () => void;
  onSelectLibrary: (libraryId: string) => void;
  onLibrariesChanged: (nextActiveId?: string | null) => Promise<void>;
}

export function LibraryModal({
  open,
  t,
  libraries,
  activeLibraryId,
  onClose,
  onSelectLibrary,
  onLibrariesChanged,
}: LibraryModalProps) {
  const [browse, setBrowse] = useState<DirectoryBrowseResult | null>(null);
  const [pathInput, setPathInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingRemove, setPendingRemove] = useState<LibrarySummary | null>(null);
  const browseSeqRef = useRef(0);

  const loadDirectory = useCallback(async (targetPath?: string) => {
    const seq = ++browseSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const data = await api.browseDirectories(targetPath);
      if (browseSeqRef.current !== seq) return;
      setBrowse(data);
      setPathInput(data.currentPath);
    } catch (err) {
      if (browseSeqRef.current !== seq) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (browseSeqRef.current === seq) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const seq = ++browseSeqRef.current;
    void api
      .browseDirectories()
      .then((data) => {
        if (cancelled || browseSeqRef.current !== seq) return;
        setBrowse(data);
        setPathInput(data.currentPath);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled || browseSeqRef.current !== seq) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  async function handleAddCurrent(initialize: boolean) {
    if (!browse) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.registerLibrary({
        root: browse.currentPath,
        initialize,
      });
      await onLibrariesChanged(result.library.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmRemove() {
    if (!pendingRemove) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.removeLibrary(pendingRemove.id);
      setPendingRemove(null);
      await onLibrariesChanged(result.lastActiveLibraryId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Dialog
        open={open}
        title={t("library.modalTitle")}
        closeLabel={t("common.close")}
        size="lg"
        bodyClassName="p-0 divide-y divide-border"
        onClose={onClose}
      >
        {/* Registered libraries */}
        <section>
          <div className="flex items-baseline justify-between gap-2 px-5 pt-4 pb-2.5">
            <h3 className="text-[13px] font-semibold text-foreground">{t("library.registered")}</h3>
            <span className="text-[11px] text-muted-foreground">{t("library.removeNote")}</span>
          </div>

          {libraries.length === 0 ? (
            <div className="px-5 py-6 text-center text-xs text-muted-foreground">
              {t("library.noneRegistered")}
            </div>
          ) : (
            <ul className="divide-y divide-border border-t border-border">
              {libraries.map((lib) => {
                const isActive = lib.id === activeLibraryId;
                return (
                  <li
                    key={lib.id}
                    className={cn(
                      "flex items-center justify-between gap-3 px-5 py-2.5 transition-colors",
                      isActive ? "bg-brand-subtle/50" : "hover:bg-surface-subtle/60",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectLibrary(lib.id);
                        onClose();
                      }}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <span
                        className={cn(
                          "flex size-7 shrink-0 items-center justify-center rounded-md border",
                          isActive
                            ? "border-brand/30 bg-card text-brand"
                            : "border-border bg-surface-subtle text-muted-foreground",
                        )}
                      >
                        {isActive ? <Check className="size-3.5" /> : <Folder className="size-3.5" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-[13px] font-medium text-foreground">{lib.name}</span>
                          {isActive ? <Badge variant="accent">{t("library.activeBadge")}</Badge> : null}
                          {lib.hasConfig ? (
                            <Badge variant="success">{t("library.hasConfigBadge")}</Badge>
                          ) : null}
                        </span>
                        <span className="block truncate font-mono text-[11px] text-muted-foreground">
                          {lib.root}
                        </span>
                      </span>
                    </button>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={busy}
                      aria-label={`${t("library.remove")} ${lib.name}`}
                      title={t("library.remove")}
                      onClick={() => setPendingRemove(lib)}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Local directory browser */}
        <section>
          <div className="space-y-2.5 px-5 pt-4 pb-3">
            <h3 className="text-[13px] font-semibold text-foreground">{t("library.browseTitle")}</h3>

            <form
              className="flex items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                void loadDirectory(pathInput);
              }}
            >
              <Input
                type="text"
                aria-label={t("library.pathInput")}
                placeholder={t("library.pathPlaceholder")}
                value={pathInput}
                onChange={(e) => setPathInput(e.target.value)}
                className="h-8 flex-1 font-mono text-xs"
              />
              <Button type="submit" variant="outline" size="sm" disabled={loading || busy}>
                {t("library.go")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                title={t("library.up")}
                aria-label={t("library.up")}
                disabled={loading || busy || !browse?.parentPath}
                onClick={() => browse?.parentPath && void loadDirectory(browse.parentPath)}
              >
                <ArrowUp className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                title={t("library.home")}
                aria-label={t("library.home")}
                disabled={loading || busy || !browse?.homePath}
                onClick={() => browse?.homePath && void loadDirectory(browse.homePath)}
              >
                <Home className="size-3.5" />
              </Button>
            </form>

            {error ? <Alert variant="destructive">{error}</Alert> : null}
          </div>

          {browse ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-y border-border bg-surface-subtle/60 px-5 py-2.5">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <code className="truncate font-mono text-xs text-foreground">{browse.currentPath}</code>
                {browse.hasConfig ? <Badge variant="success">{t("library.hasConfigBadge")}</Badge> : null}
              </div>
              <Button
                type="button"
                variant="default"
                size="xs"
                disabled={busy}
                onClick={() => void handleAddCurrent(!browse.hasConfig)}
              >
                <FolderPlus className="size-3" />
                <span>{browse.hasConfig ? t("library.addCurrent") : t("library.initAndAdd")}</span>
              </Button>
            </div>
          ) : null}

          <div className="max-h-60 divide-y divide-border overflow-y-auto" aria-busy={loading}>
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                <span>{t("common.loading")}</span>
              </div>
            ) : browse && browse.entries.length > 0 ? (
              browse.entries.map((entry) => (
                <button
                  key={entry.path}
                  type="button"
                  onClick={() => void loadDirectory(entry.path)}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 px-5 py-2 text-left text-[13px] text-foreground transition-colors hover:bg-surface-subtle/70 focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {entry.hasConfig ? (
                      <FolderCheck className="size-3.5 shrink-0 text-status-ok-fg" />
                    ) : (
                      <Folder className="size-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <span className="truncate">{entry.name}</span>
                  </span>
                  {entry.hasConfig ? <Badge variant="success">{t("library.hasConfigBadge")}</Badge> : null}
                </button>
              ))
            ) : (
              <div className="py-8 text-center text-xs text-muted-foreground">{t("library.emptyDir")}</div>
            )}
          </div>
        </section>
      </Dialog>

      <ConfirmDialog
        open={Boolean(pendingRemove)}
        title={t("library.removeTitle")}
        description={
          pendingRemove ? `${pendingRemove.name} (${pendingRemove.root}) · ${t("library.removeNote")}` : ""
        }
        confirmLabel={t("library.removeConfirm")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        pending={busy}
        onConfirm={() => void handleConfirmRemove()}
        onCancel={() => setPendingRemove(null)}
      />
    </>
  );
}
