/**
 * The dashboard's keyboard shortcuts (docs/adr/0086), as a function from a
 * key press to what it means. `useShortcuts` listens for presses and
 * `DashboardClient` decides what each one does.
 *
 * - ⌘K on a Mac, Ctrl+K elsewhere: open the command palette.
 * - /: jump to the search box.
 * - N: new snippet.
 * - ?: the list of shortcuts.
 *
 * The single keys only count when you aren't typing, so "n" in a title is
 * still an n. None of them count while a dialog is open (the preview, a
 * form, the palette itself), since the dialog owns the keyboard then.
 */

import { isImeKey } from "@/lib/ime";

export type Shortcut = "palette" | "search" | "new" | "shortcuts";

/** The parts of a KeyboardEvent this needs, so tests can pass plain objects. */
export type KeyPress = {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  defaultPrevented?: boolean;
};

export type ShortcutContext = {
  /** Focus is in a text box, a list, or anything else that takes typing. */
  typing: boolean;
  /** A modal dialog is open. */
  dialogOpen: boolean;
  /** A Mac, iPhone, or iPad, where the palette's key is ⌘ instead of Ctrl. */
  apple: boolean;
};

/**
 * Which shortcut a key press is, or null.
 *
 * ⌘K works while typing too: it's the way to the palette from anywhere,
 * search box included, and it never types anything. Only ⌘ counts on a Mac,
 * where Ctrl+K in a text box deletes to the end of the line.
 */
export function shortcutFor(
  press: KeyPress,
  context: ShortcutContext,
): Shortcut | null {
  if (press.defaultPrevented || isImeKey(press) || context.dialogOpen) {
    return null;
  }
  const command = context.apple ? press.metaKey : press.ctrlKey;
  const otherCommand = context.apple ? press.ctrlKey : press.metaKey;
  if (
    command &&
    !otherCommand &&
    !press.altKey &&
    !press.shiftKey &&
    press.key.toLowerCase() === "k"
  ) {
    return "palette";
  }

  if (context.typing || press.repeat) return null;
  if (press.metaKey || press.ctrlKey || press.altKey) return null;
  // "?" and "/" are judged by the character, since many keyboards need
  // Shift for them: "?" on most, "/" on a German one (Shift+7).
  if (press.key === "?") return "shortcuts";
  if (press.key === "/") return "search";
  // Shift+N is left alone. Caps Lock's "N" still counts.
  if (press.shiftKey) return null;
  if (press.key.toLowerCase() === "n") return "new";
  return null;
}

/** The parts of an element `isTypingTarget` reads. */
export type MaybeTypingTarget = {
  tagName: string;
  isContentEditable?: boolean;
} | null;

/**
 * Whether focus is somewhere a key types something, so a single-key
 * shortcut should leave it alone.
 */
export function isTypingTarget(element: MaybeTypingTarget): boolean {
  if (!element) return false;
  const tag = element.tagName.toUpperCase();
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    element.isContentEditable === true
  );
}

/**
 * Whether the browser is on a Mac, iPhone, or iPad, from its user agent.
 * iPadOS Safari calls itself a Mac, which is right here: its keyboards have ⌘.
 */
export function isApplePlatform(userAgent: string): boolean {
  return /Mac|iPhone|iPad|iPod/.test(userAgent);
}

/** The palette's key, written the way the platform writes it. */
export function paletteKeyLabel(apple: boolean): string {
  return apple ? "⌘K" : "Ctrl K";
}

/** Every shortcut, for the list `?` opens. */
export function shortcutList(apple: boolean): { keys: string; does: string }[] {
  return [
    { keys: paletteKeyLabel(apple), does: "Open the command palette" },
    { keys: "/", does: "Jump to the search box" },
    { keys: "N", does: "New snippet" },
    { keys: "?", does: "Show this list" },
  ];
}
