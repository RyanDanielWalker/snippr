# 0085. Leave room for toasts below the snippet form on every screen

- **Status:** Accepted
- **Date:** 2026-11-30
- **Related:** `src/lib/toasts.ts`, `src/components/SnippetFormModal.tsx`, `e2e/demo.spec.ts`, [0074](./0074-leave-room-for-toasts-at-the-bottom-of-phone-dialogs.md), [0077](./0077-a-sticky-button-bar-on-the-snippet-form.md), [0084](./0084-close-1-6-scope-1-6-1-to-rough-edges-then-1-7-to-a-command-palette.md)

## In plain English

On a laptop with a short browser window, a toast in the bottom-right corner could sit on the edit form's Save button until it went away. Now the form's scroll area stops 5rem (80px) above the bottom of every window 640px wide or more, and a toast lands in that strip instead. Phones keep the 6rem they already had. On a tall window, the only visible change is that the form sits 40px above center.

## Context

[0074](./0074-leave-room-for-toasts-at-the-bottom-of-phone-dialogs.md) left room for toasts at the bottom of dialogs on phones only. On wider screens a toast sits in the bottom-right corner, and the dialogs looked clear of it. [0077](./0077-a-sticky-button-bar-on-the-snippet-form.md) then put the form's buttons in a *sticky* bar, one that sticks to the bottom edge of the form's scroll area while the fields scroll under it. On a phone that edge was 6rem up. On a laptop it was the window's bottom edge. 0077 listed what that meant as a parked consequence: on a short window, a toast could sit on Save. It became an item of 1.6.1 ([0084](./0084-close-1-6-scope-1-6-1-to-rough-edges-then-1-7-to-a-command-palette.md)).

Claude measured it in Chromium before offering options:

- A toast is 384px wide, 46px tall, and 16px up, so it reaches 62px up from the bottom.
- The form with its 1rem frame is 712px to 736px tall in the demo. Its height depends on what's in it. For example, the line "No formatter for Python here..." under the code adds 24px.
- Save sits at the right end of the form. On a window narrower than about 1520px, that's under the toast's corner.
- **When the form doesn't fit,** its bar sticks to the window's bottom edge, and Save ends 12px up. The toast covers it. Measured at 1280x632 and 1366x657, a common laptop window once the browser's toolbars take their share.
- **When the form just fits,** it's centered, and Save ends about `(window height - form height) / 2 + 40` px up. Below about 780px tall that's still under 62, so the toast covers it there too.

Delete, at the left end of the bar, was never covered. Neither were the preview's buttons, since the preview is at most 85% of the window's height and centered.

## Options considered

All three leave room below the form's scroll area, the idea 0074 used on phones. They differ in when.

1. **Room on every window 640px wide or more.** The scroll area stops 5rem up at every height.
   - Cost: on a tall window, the form is centered in a slightly shorter area, so it sits 40px above center.
   - Cost: on a window under about 800px tall, the form has 80px less room and scrolls a little where it used to fit. A 1440x789 MacBook Air window is one.
   - Upside: no number depends on the form's height. Whatever the form holds, the bar sticks 80px up when it doesn't fit, and Save sits even higher when it does.
2. **Room only on short windows.** The same 5rem, applied with a *height media query*: a CSS rule that applies only when the window is shorter than a set number, like `@media (max-height: 820px)`.
   - Upside: tall windows don't change at all.
   - Cost: the number has to stay above the form's height plus the toast. The form's height already varies by 24px with its content, and a new field would make it taller. Then Save is covered again on some windows until someone raises the number. A test just above the cutoff would catch that, but only for the content in the test.
3. **Room only while a toast is showing.** The toaster reports the height of its stack of toasts, and the form leaves exactly that much room.
   - Upside: no cost when no toast is showing, and it would handle two or three toasts stacked.
   - Cost: the form changes size when a toast comes or goes. A toast is usually already up when the form opens and leaves a few seconds later, so the bar and Save would jump 80px down just as you reach for them. It's also the most code.

Claude also looked at moving only the bar. A sticky element can be given a distance from the edge (`bottom: 5rem` instead of `bottom: 0`). But a sticky element can't leave its parent's box, and the bar is the last thing in the form. When the form fits the window, there's nothing to scroll, so a bar pushed 5rem up would sit over the Tags field for good. So every option moves the scroll area's edge instead.

## Decision

**Option 1, picked by Ryan.** Claude recommended it. Ryan replied: "your recommendation looks good".

- **`TOAST_ROOM_EDGE` in `src/lib/toasts.ts` is now `bottom-24 sm:bottom-20`.** `bottom-24` is the scroll area's bottom edge 6rem up, as on phones before. `sm:bottom-20` makes it 5rem from the `sm` width (640px) up. The form's scroll area used to carry `bottom-0` beside it, for wider screens. That's gone, since the constant now covers every width.
- **Why 5rem on wider screens and not 6.** A toast there is 384px wide, so a long message wraps to a second line, and a two-line toast reaches about 82px up. With the bar stuck 80px up, Save ends 92px up, clear of a two-line toast by 10px and a one-line toast by 30px. 6rem would also work, but it takes another 16px from every short window and buys nothing a toast needs.
- **The scroll area still has no bottom padding** and still has `scroll-pb-20`, for the reasons in 0077. Only where its bottom edge sits has changed.

## How it's checked

`e2e/demo.spec.ts` runs in Chromium at its desktop size. Right after "Moved to Unorganized." shows, it rests the pointer on that toast, which pauses its timer, so the toast can't leave mid-check. Then it opens Slugify's edit form from the keyboard at 1366x657, where the form scrolls, and at 1366x740, where it fits but sits low. Each time, Save has to end above the toast's top edge. On the old layout both failed: at 657, Save ended at 645px with the toast's top at 595px, and at 740 Save ended at 686px with the toast's top at 678px. The check shares the demo test's demo instead of starting its own, since a run may start only 5 demos an hour. The phone test still passes. Both tests also pass in WebKit and Firefox. Screenshots at 1366x657 and 1920x1080 were checked by eye.

## Consequences

- **Good:** Save on the edit form can be pressed the moment it opens, toast or not, on any screen. That closes the gap 0077 parked.
- **Good:** it holds however tall the form gets, because nothing in it depends on the form's height.
- **Bad:** on a tall window, the form sits 40px above center.
- **Bad:** on a window under about 800px tall, the form scrolls a little where it used to fit, and an 80px strip of dimmed page shows below it even when no toast is up.
- **Bad, as on phones:** two or three toasts at once are taller than the room, so the top one can still reach Save. That's rare, since most actions show one toast.
- **Checked in three engines, not on real devices.** The demo and phone tests passed in Chromium, WebKit (Safari's engine), and Firefox with `playwright.browsers.config.ts`. Nobody has tried it in Safari on a real laptop.
