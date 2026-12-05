import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { WebTranslator } from "../i18n";
import type { DirectoryBrowseResult, LibrarySummary } from "../types";
import { ModalShell } from "./ModalShell";

interface LibraryModalProps {
  t: WebTranslator;
  libraries: LibrarySummary[];
  activeLibraryId: string | null;
  onClose: () => void;
  onSelectLibrary: (libraryId: string) => void;
  onLibrariesChanged: (nextActiveId?: string | null) => Promise<void>;
}

export function LibraryModal({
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

  const loadDirectory = useCallback(async (targetPath?: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.browseDirectories(targetPath);
      setBrowse(data);
      setPathInput(data.currentPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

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

  async function handleRemove(libraryId: string) {
    setBusy(true);
    setError(null);
    try {
      const result = await api.removeLibrary(libraryId);
      await onLibrariesChanged(result.lastActiveLibraryId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell title={t("library.modalTitle")} closeLabel={t("common.close")} wide onClose={onClose}>
      <div className="modal-body modal-split">
        <section className="modal-section">
          <h3>{t("library.registered")}</h3>
          <p className="hint-text">{t("library.removeNote")}</p>
          {libraries.length === 0 ? (
            <div className="empty-inline">{t("library.noneRegistered")}</div>
          ) : (
            <ul className="library-list">
              {libraries.map((lib) => (
                <li key={lib.id} className={`library-row${lib.id === activeLibraryId ? " active" : ""}`}>
                  <button
                    type="button"
                    className="library-row-main"
                    onClick={() => {
                      onSelectLibrary(lib.id);
                      onClose();
                    }}
                  >
                    <span className="library-row-name">
                      {lib.name}
                      {lib.hasConfig ? (
                        <span className="pill pill-success">{t("library.hasConfigBadge")}</span>
                      ) : null}
                    </span>
                    <span className="library-row-path">{lib.root}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs btn-danger-text"
                    disabled={busy}
                    onClick={() => void handleRemove(lib.id)}
                  >
                    {t("library.remove")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="modal-section">
          <h3>{t("library.browseTitle")}</h3>
          <form
            className="path-bar"
            onSubmit={(e) => {
              e.preventDefault();
              void loadDirectory(pathInput);
            }}
          >
            <input
              type="text"
              className="input"
              aria-label={t("library.pathInput")}
              placeholder={t("library.pathPlaceholder")}
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
            />
            <button type="submit" className="btn btn-sm" disabled={loading || busy}>
              {t("library.go")}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={loading || busy || !browse?.parentPath}
              onClick={() => browse?.parentPath && void loadDirectory(browse.parentPath)}
            >
              {t("library.up")}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={loading || busy || !browse?.homePath}
              onClick={() => browse?.homePath && void loadDirectory(browse.homePath)}
            >
              {t("library.home")}
            </button>
          </form>

          {error ? <div className="alert alert-danger">{error}</div> : null}

          {browse ? (
            <div className="browse-current-bar">
              <div className="browse-current-info">
                <code className="mono-path">{browse.currentPath}</code>
                {browse.hasConfig ? (
                  <span className="pill pill-success">{t("library.hasConfigBadge")}</span>
                ) : null}
              </div>
              <div className="browse-current-actions">
                {browse.hasConfig ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy}
                    onClick={() => void handleAddCurrent(false)}
                  >
                    {t("library.addCurrent")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy}
                    onClick={() => void handleAddCurrent(true)}
                  >
                    {t("library.initAndAdd")}
                  </button>
                )}
              </div>
            </div>
          ) : null}

          <div className="dir-list" aria-busy={loading}>
            {loading ? (
              <div className="empty-inline">{t("common.loading")}</div>
            ) : browse && browse.entries.length > 0 ? (
              browse.entries.map((entry) => (
                <button
                  key={entry.path}
                  type="button"
                  className="dir-item"
                  onClick={() => void loadDirectory(entry.path)}
                >
                  <span className="dir-item-name">📁 {entry.name}</span>
                  {entry.hasConfig ? (
                    <span className="pill pill-success">{t("library.hasConfigBadge")}</span>
                  ) : null}
                </button>
              ))
            ) : (
              <div className="empty-inline">{t("library.emptyDir")}</div>
            )}
          </div>
        </section>
      </div>
    </ModalShell>
  );
}
