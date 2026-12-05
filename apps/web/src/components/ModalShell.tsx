import { type ReactNode, useEffect } from "react";

interface ModalShellProps {
  title: string;
  closeLabel: string;
  wide?: boolean;
  headerActions?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}

export function ModalShell({
  title,
  closeLabel,
  wide = false,
  headerActions,
  onClose,
  children,
}: ModalShellProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="modal-backdrop">
      <button type="button" className="modal-backdrop-dismiss" aria-label={closeLabel} onClick={onClose} />
      <dialog open className={`modal${wide ? " modal-wide" : ""}`} aria-label={title}>
        <div className="modal-header">
          <h2>{title}</h2>
          <div className="inline-actions">
            {headerActions}
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              {closeLabel}
            </button>
          </div>
        </div>
        {children}
      </dialog>
    </div>
  );
}
