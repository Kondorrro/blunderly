import { useEffect, useId, useRef } from "react";

interface ConfirmDialogProps {
  title: string;
  message: string;
  onYes: () => void;
  onNo: () => void;
}

/** Modal yes/no question. Escape and clicking outside count as "No". */
export function ConfirmDialog({ title, message, onYes, onNo }: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    // Closing returns focus to the element that opened the dialog.
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="confirm-dialog"
      aria-labelledby={titleId}
      onCancel={onNo}
      onClick={(event) => {
        // The content fills the dialog, so only the backdrop targets the dialog itself.
        if (event.target === event.currentTarget) {
          onNo();
        }
      }}
    >
      <div className="confirm-dialog__content">
        <h2 id={titleId}>{title}</h2>
        <p>{message}</p>
        <div className="confirm-dialog__actions">
          <button type="button" className="btn" onClick={onNo} autoFocus>
            No
          </button>
          <button type="button" className="btn btn--danger" onClick={onYes}>
            Yes
          </button>
        </div>
      </div>
    </dialog>
  );
}
