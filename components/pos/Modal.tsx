"use client";

import { useEffect, useId } from "react";
import { X } from "lucide-react";

// A dialog. On phones it rises from the bottom edge, where the thumb reaches it; from 640px it is centred.
// Escape closes it when the caller gives an onClose.
export function Modal({ title, children, onClose, wide }: { title: string; children: React.ReactNode; onClose?: () => void; wide?: boolean }) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className={`flex max-h-[92dvh] w-full flex-col rounded-t-panel border border-line bg-card shadow-pop sm:rounded-panel ${wide ? "sm:max-w-2xl" : "sm:max-w-md"}`}>
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-4">
          <h2 id={titleId} className="font-display text-xl text-ink">{title}</h2>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-control text-muted hover:bg-card-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <X aria-hidden size={20} />
            </button>
          )}
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain p-5">{children}</div>
      </div>
    </div>
  );
}
