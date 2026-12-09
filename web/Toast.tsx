// The toast at the bottom: what just happened, with Undo, Open it and Next task where they apply. App.tsx keeps its
// state; the design gallery shows it with a long text (the design audit checks it at every width).
export type ToastState = { text: string; undo?: boolean; next?: string; open?: string };

export function Toast({ toast, onUndo, onOpen, onNext }: { toast: ToastState; onUndo: () => void; onOpen: () => void; onNext: () => void }) {
  return (
    <div className="toast" role="status">
      {toast.text}
      {toast.undo && (
        <button type="button" className="toast-undo" onClick={onUndo} data-tip="Undo · Z" data-hint="undo">
          Undo <kbd>Z</kbd>
        </button>
      )}
      {toast.open && (
        <button type="button" className="toast-btn go" onClick={onOpen} data-tip="Open that task">
          Open it
        </button>
      )}
      {toast.next && (
        <button type="button" className="toast-btn go" onClick={onNext} data-tip="Next task that needs you · →" data-hint="next">
          Next task <kbd>→</kbd>
        </button>
      )}
    </div>
  );
}
