"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useConfirmPress } from "@/components/useConfirmPress";
import { useToast } from "@/components/Toaster";
import { callApi } from "@/lib/api-client";
import { unavailableButton } from "@/lib/unavailable-button";

/**
 * Empties Recently deleted for good (docs/adr/0070). It can't be undone, so
 * it keeps the two-step confirm that Delete dropped: the first press arms it,
 * the second empties. The error stays inline next to the button
 * (docs/adr/0017). Success is a toast, because the view goes back to All
 * snippets once the trash is empty, and the button goes with it.
 */
export default function EmptyTrashButton() {
  const router = useRouter();
  const toast = useToast();
  const [emptying, startEmptying] = useTransition();
  const confirm = useConfirmPress();
  const [error, setError] = useState<string | null>(null);

  function press() {
    if (emptying) return;
    if (!confirm.press()) return;
    setError(null);
    startEmptying(async () => {
      // No body: the route empties the signed-in user's trash, nothing else.
      const result = await callApi("/api/trash", "DELETE", undefined);
      if (!result.ok) {
        confirm.disarm();
        setError(result.error);
        return;
      }
      // The toast and the emptied view land in the same render.
      // Second startTransition: see "The second startTransition" in
      // docs/ARCHITECTURE.md.
      startEmptying(() => {
        confirm.disarm();
        toast("Recently deleted is empty.");
        router.refresh();
      });
    });
  }

  return (
    <div className="flex items-baseline gap-3">
      {error && (
        <p role="alert" className="text-xs text-danger-text">
          {error}
        </p>
      )}
      <button
        // Keeps focus while it works (docs/adr/0082).
        onClick={press}
        {...unavailableButton(emptying)}
        className={`text-xs case-control transition ${
          confirm.armed
            ? "text-danger-text"
            : "text-fg-subtle hover:text-danger-text"
        }`}
      >
        {emptying ? "Emptying..." : confirm.armed ? "Confirm empty" : "Empty"}
      </button>
    </div>
  );
}
