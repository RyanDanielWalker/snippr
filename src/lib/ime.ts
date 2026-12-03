/**
 * Whether a key press belongs to an IME (input method editor) rather than to
 * Snippr.
 *
 * An IME is how Japanese, Chinese, Korean, and other scripts are typed: you
 * type sounds, a list of characters comes up, and Enter confirms the ones
 * you want. Typing "matsu" and pressing Enter turns it into 待つ. That Enter
 * is the IME's, and so is the Escape that backs out of a choice. If a text
 * box treats them as its own, an AI search goes out on half-typed words, or
 * a folder is saved with a name nobody finished (2026-12-01 audit, finding
 * 4).
 *
 * Browsers mark those keys two ways, so this checks both:
 *
 * - `isComposing` is true while a composition is under way. Chrome and
 *   Firefox set it on the confirming Enter.
 * - `keyCode` 229 means "an IME handled this key". Safari ends the
 *   composition just before the confirming Enter's keydown, so that keydown
 *   has `isComposing: false` and only the 229 gives it away. `keyCode` is
 *   deprecated, but nothing has replaced it for this.
 *
 * Pass a DOM `KeyboardEvent`, or React's `e.nativeEvent`.
 */
export function isImeKey(press: {
  isComposing?: boolean;
  keyCode?: number;
}): boolean {
  return press.isComposing === true || press.keyCode === 229;
}
