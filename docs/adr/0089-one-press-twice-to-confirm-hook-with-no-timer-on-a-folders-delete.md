# 0089. One press-twice-to-confirm hook, with no timer on a folder's Delete

- **Status:** Accepted
- **Date:** 2026-12-03
- **Related:** `src/lib/confirm-press.ts`, `src/components/useConfirmPress.ts`, `src/components/useDeleteSnippet.ts`, `src/components/EmptyTrashButton.tsx`, `src/components/ConnectClient.tsx`, `src/components/FolderMenu.tsx`, [2026-12-01 audit](../audits/2026-12-01.md) finding 7, [0065](./0065-close-1-2-1-and-scope-1-3-to-finishing-the-archive.md), [0067](./0067-recently-deleted-a-30-day-trash-emptied-when-the-library-loads.md), [0070](./0070-one-press-delete-with-undo-and-an-empty-button.md)

## In plain English

Four buttons ask you to press twice before they do something that can't be undone: Delete forever, Empty, revoking a token, and deleting a folder. Each had its own copy of the code. Now they share one. Three of them go back to normal if you don't press again within 3 seconds. A folder's Delete still waits until you close its menu, because it shows a note you need time to read.

## Context

*Press twice to confirm* means the first press doesn't act. It *arms* the button: the label changes to something like "Confirm delete", and the second press does it. It's a lighter guard than a "Are you sure?" dialog, for actions with no Undo.

By 1.7 four buttons did this, built four ways:

- `useDeleteSnippet.ts` (Delete forever) had a 3-second timer that disarms the button, in a constant `CONFIRM_MS`.
- `ConnectClient.tsx` (Revoke) had a copy of the same timer.
- `EmptyTrashButton.tsx` (Empty) copied it again when [0070](./0070-one-press-delete-with-undo-and-an-empty-button.md) added the button.
- `FolderMenu.tsx` (a folder's Delete) had no timer. It disarms only when the folder's `⋯` is pressed again. Its armed state shows a note with what happens to the folder's snippets ([0065](./0065-close-1-2-1-and-scope-1-3-to-finishing-the-archive.md)), like "Its 3 snippets move to Unorganized. Its 2 archived snippets stay archived, without a folder."

The audits on 2026-11-18 and 2026-12-01 both noted the copies (finding 7 in the second). Copies drift: a fix to one, like stopping the timer when the button leaves the page, has to be made three times, and the next button would make a fifth copy.

Merging them meant answering whether the folder's Delete should get the timer too, which changes how it behaves.

## Options considered

Claude laid out three options for the folder's Delete, recommending option 1:

1. **No timer for the folder; the shared hook makes the timer optional.** The folder behaves as it does today. Its note can be read at any pace, and closing the menu disarms it already. The four buttons still don't behave exactly alike.
2. **The folder gets the 3-second timer too.** All four alike. But 3 seconds is short for reading a two-sentence note before the button resets under you.
3. **The folder gets a longer timer, around 8 seconds.** Alike in spirit, with time to read. Two timings to explain.

## Decision

**Option 1.** Ryan chose it on 2026-12-03, answering "yup, whatever you recommend" to the recommendation above.

- `confirmPress(disarmAfterMs, onArmedChange)` in `src/lib/confirm-press.ts` holds the rules: the first press arms and starts the timer, the second confirms and stops it, `disarm()` resets, and `dispose()` stops a pending timer. `disarmAfterMs` of `null` means no timer. It's plain TypeScript, outside React, so its tests run the clock with Vitest's fake timers.
- `useConfirmPress(disarmAfterMs = CONFIRM_MS)` in `src/components/useConfirmPress.ts` wraps it for components. It returns `armed` for the label, `press()`, which says whether this press confirms, and `disarm()`.
- Delete forever, Empty, and Revoke use the default, 3 seconds. The folder's Delete passes `null`, and its `⋯` calls `disarm()`.
- **A confirming press leaves the button armed** while the work runs, as all four did before. So Revoke stays red while it reads "Revoking...". A failure calls `disarm()`, also as before.

Nothing a visitor can see changed. This is the same behavior in one place.

## Consequences

- **Good:** one place for the rules, with tests for the timer, which none of the copies had. A fifth button is one line.
- **Good:** the timer is stopped when a button leaves the page in every case, through `dispose()`, instead of each copy remembering to.
- **Bad:** the folder's Delete still behaves differently from the other three. That's on purpose, and the reason is written at the call site, but it's one more thing to know.
- **Follow-ups:** none.
