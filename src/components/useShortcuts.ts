"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  isApplePlatform,
  isTypingTarget,
  shortcutFor,
  type Shortcut,
} from "@/lib/shortcuts";

// The platform never changes while the page is open.
const subscribe = () => () => {};

/**
 * Whether the reader is on a Mac, iPhone, or iPad, so the palette's key can
 * say ⌘K or Ctrl K.
 *
 * True on the server, which can't know. Right after hydration React renders
 * again with the browser's answer, the same way `useTimeZone` does, so the
 * two renders agree and React reports no mismatch.
 */
export function useIsApple(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => isApplePlatform(navigator.userAgent),
    () => true,
  );
}

/**
 * Listens for the dashboard's keyboard shortcuts on the whole page and calls
 * `onShortcut` with the one pressed (docs/adr/0086). Which keys count is
 * `shortcutFor`, in src/lib/shortcuts.ts.
 *
 * A dialog counts as open when anything on the page has
 * `aria-modal="true"`: the preview, the snippet form, the phone folder
 * drawer, the palette, and the shortcut list all do.
 */
export function useShortcuts(
  apple: boolean,
  onShortcut: (shortcut: Shortcut) => void,
) {
  // The latest handler, so the listener isn't added again on every render.
  const handler = useRef(onShortcut);
  useEffect(() => {
    handler.current = onShortcut;
  });

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const shortcut = shortcutFor(e, {
        typing: isTypingTarget(document.activeElement as HTMLElement | null),
        dialogOpen: document.querySelector('[aria-modal="true"]') !== null,
        apple,
      });
      if (!shortcut) return;
      // ⌘K would otherwise reach the browser's own search bar, and "/"
      // Firefox's quick find, and the key typed into the search box.
      e.preventDefault();
      handler.current(shortcut);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [apple]);
}
