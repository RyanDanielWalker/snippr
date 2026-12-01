"use client";

import { useEffect } from "react";
import { useDialogFocus } from "@/components/useDialogFocus";
import { shortcutList } from "@/lib/shortcuts";

/**
 * The list of keyboard shortcuts, opened with "?" or from the palette
 * (docs/adr/0086). Escape, Close, or a click outside closes it.
 */
export default function ShortcutsDialog({
  apple,
  onClose,
}: {
  apple: boolean;
  onClose: () => void;
}) {
  const dialogRef = useDialogFocus<HTMLDivElement>();

  useEffect(() => {
    function handleEsc(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 bg-overlay flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        tabIndex={-1}
        className="outline-none bg-surface border border-line rounded-panel w-full max-w-sm p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="shortcuts-title" className="text-lg font-medium text-fg mb-4">
          Keyboard shortcuts
        </h2>
        <dl className="space-y-3 text-sm">
          {shortcutList(apple).map(({ keys, does }) => (
            <div key={keys} className="flex items-center justify-between gap-4">
              <dt className="text-fg-muted">{does}</dt>
              <dd>
                <kbd className="font-mono text-xs text-fg bg-surface-raised border border-line-strong rounded-chip px-2 py-1">
                  {keys}
                </kbd>
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-fg-subtle mt-4">
          The single keys work when you aren&apos;t typing in a box.
        </p>
        <div className="flex justify-end mt-6">
          <button
            type="button"
            onClick={onClose}
            className="text-sm case-control text-fg-muted hover:text-fg bg-surface-raised border border-line rounded-box px-4 py-2"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
