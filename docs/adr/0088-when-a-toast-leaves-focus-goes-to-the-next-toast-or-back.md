# 0088. When a toast leaves, focus goes to the next toast, or back where it was

- **Status:** Accepted. Extends [0082](./0082-keep-keyboard-focus-when-a-button-is-busy-or-its-item-leaves.md) to toasts. Leaves [0070](./0070-one-press-delete-with-undo-and-an-empty-button.md)'s rule as it is: a new toast still doesn't take focus.
- **Date:** 2026-12-03
- **Related:** `src/components/Toaster.tsx`, `src/components/useKeepFocus.ts`, `src/lib/focus-after-removal.ts`, `e2e/toast-focus.spec.ts`, [2026-12-01 audit](../audits/2026-12-01.md) finding 3, [0021](./0021-hand-rolled-toasts-for-what-happens-out-of-sight.md), [0070](./0070-one-press-delete-with-undo-and-an-empty-button.md), [0082](./0082-keep-keyboard-focus-when-a-button-is-busy-or-its-item-leaves.md)

## In plain English

Pressing ✕ or Undo on a toast from the keyboard used to drop you at the top of the page, because the button you pressed left with its toast. Now focus moves to the next toast's ✕ if another toast is up, so you can clear a stack of them with Enter. When the last one goes, focus returns to where it was before you went into the toasts.

## Context

A *toast* is the short message in the corner that says something happened out of sight, like "Moved to Recently deleted." Some carry an Undo button ([0070](./0070-one-press-delete-with-undo-and-an-empty-button.md)). Error toasts stay until someone dismisses them. Up to three show at once.

*Focus* is the element the keyboard is talking to. When the focused element leaves the page, the browser doesn't pick a neighbor. Focus falls back to the page itself, and the next Tab starts again from the top. [0082](./0082-keep-keyboard-focus-when-a-button-is-busy-or-its-item-leaves.md) fixed this for cards, folders, and tokens with `useKeepFocus`, but didn't cover toasts. The 2026-12-01 audit found it (finding 3). A keyboard user hits it on every error toast, since those only go when dismissed.

Toasts are different from the other lists in one way: they sit apart from the page, in a corner, and a keyboard user only goes into them on purpose, with Tab. So when the last one goes, there's nothing *in* the list to fall back to, the way a heading is the fallback above the cards.

## Options considered

Claude laid out three options, with option 2 recommended:

1. **Back to where focus was before it went into the toasts.** Closest to how a dialog gives focus back when it closes. Costs remembering that element, and a fallback if it's gone too, like the view's heading.
2. **The next toast if one is up, otherwise the same place as option 1.** Lets a keyboard user clear several toasts with Tab and Enter without finding each one again. Costs a little more logic, and focus stays in the corner while toasts remain.
3. **Always the next toast, otherwise the view's heading.** The simplest rule, but it can land you far from where you were working.

## Decision

**Option 2.** Ryan chose it on 2026-12-03: "Option 2".

Claude made these choices under it:

- **The next toast's ✕, not its Undo.** Focus lands on ✕ even when the toast has an Undo. Someone pressing Enter to clear toasts would otherwise undo a delete they meant to keep.
- **"Next" follows `focusAfterRemoval`:** the toast after the one that left, or the one before it if that was the newest. Toasts are kept newest last.
- **Every way a toast leaves is covered,** not only ✕. Undo removes its toast, and a fourth toast pushes out the oldest, so focus in that one would drop too. All three go through the same check, because `useKeepFocus` looks after each render rather than hooking into one button.
- **Where focus was before** means the last element focused outside the toasts. `ToastProvider` remembers it with a `focusin` listener. If that element has left the page, or sits behind an open dialog (inert), focus goes to the page's own fallback, marked `data-focus-fallback="page"`: the view's heading or empty state on the dashboard, and "Your tokens" on the Connect page. If there's none of those either, focus stays where the browser leaves it, as before.
- **`useKeepFocus` gains an optional `fallback` argument** instead of a second hook. Toasts are a list like the others; only their fallback lives outside the list.

## Consequences

- **Good:** a keyboard user can dismiss toasts, including every error toast, without losing their place. The same hook covers the cards, the folders, the tokens, and now the toasts.
- **Good:** `e2e/toast-focus.spec.ts` failed on the old code before the change, and passes in Chromium, WebKit, and Firefox.
- **Bad:** "Where focus was before" is literal. A keyboard user Tabs through every control between their place and the toasts, so the element remembered is the last one they passed, usually the last control on the page, not the card they acted on. That matches option 1's wording, and it beats the top of the page, but it isn't always where they started.
- **Bad:** the fallback for a remembered element that's gone isn't covered by an end-to-end test. It takes a dialog closing or an element leaving while focus sits in a toast, which is awkward to set up. It's three lines in `Toaster.tsx`.
- **Follow-ups:** none.
