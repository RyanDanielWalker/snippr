"use client";

import { useEffect, useState } from "react";
import { CONFIRM_MS, confirmPress } from "@/lib/confirm-press";

/**
 * Press twice to confirm (docs/adr/0089). The first press of the button arms
 * it, and the second confirms:
 *
 * ```ts
 * const confirm = useConfirmPress();
 * function handleClick() {
 *   if (!confirm.press()) return; // only armed
 *   // ...do the thing, and confirm.disarm() if it fails
 * }
 * ```
 *
 * `confirm.armed` is for the label, like "Confirm delete". An armed button
 * goes back after 3 seconds. Pass `null` to keep it armed until `disarm()`.
 * The rules live in src/lib/confirm-press.ts, with tests.
 */
export function useConfirmPress(disarmAfterMs: number | null = CONFIRM_MS) {
  const [armed, setArmed] = useState(false);
  // Made once, on the first render. A later disarmAfterMs is ignored, and no
  // caller changes it.
  const [confirm] = useState(() => confirmPress(disarmAfterMs, setArmed));
  useEffect(() => () => confirm.dispose(), [confirm]);
  return { armed, press: confirm.press, disarm: confirm.disarm };
}
