/**
 * Press twice to confirm, for actions that can't be undone: Delete forever,
 * Empty, revoking a token, disconnecting an app, and deleting a folder
 * (docs/adr/0089).
 *
 * The first press *arms* the button: it turns into "Confirm delete" or the
 * like, and nothing happens yet. The second press confirms. For example,
 * Empty, then Confirm empty within 3 seconds, empties Recently deleted;
 * Empty, then nothing for 3 seconds, and the button goes back to Empty.
 *
 * `disarmAfterMs` is how long an armed button waits for its second press.
 * `null` means it waits until something calls `disarm()`. A folder's Delete
 * works that way: its armed state shows a note about the folder's snippets
 * that takes longer than 3 seconds to read, and reopening the folder's menu
 * disarms it anyway.
 *
 * A confirming press leaves it armed, so the button keeps its armed look
 * while the work runs. The caller disarms it if the work fails.
 *
 * `useConfirmPress` (src/components/useConfirmPress.ts) wraps this for
 * components. It lives here, outside React, so its tests can run the clock
 * with fake timers.
 */

/** How long Delete forever, Empty, Revoke, and Disconnect stay armed. */
export const CONFIRM_MS = 3000;

export type ConfirmPress = {
  /** True when this press confirms. False when it only armed the button. */
  press(): boolean;
  /** Back to the first press, say after the work failed. */
  disarm(): void;
  /** Stops a pending timer, when the button leaves the page. */
  dispose(): void;
};

export function confirmPress(
  disarmAfterMs: number | null,
  onArmedChange: (armed: boolean) => void,
): ConfirmPress {
  let armed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function set(next: boolean) {
    if (next === armed) return;
    armed = next;
    onArmedChange(next);
  }

  function stopTimer() {
    clearTimeout(timer);
    timer = undefined;
  }

  return {
    press() {
      if (armed) {
        stopTimer();
        return true;
      }
      set(true);
      if (disarmAfterMs !== null) {
        timer = setTimeout(() => {
          timer = undefined;
          set(false);
        }, disarmAfterMs);
      }
      return false;
    },
    disarm() {
      stopTimer();
      set(false);
    },
    dispose: stopTimer,
  };
}
