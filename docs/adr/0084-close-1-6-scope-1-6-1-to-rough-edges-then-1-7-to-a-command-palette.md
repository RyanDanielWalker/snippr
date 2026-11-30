# 0084. Close 1.6, scope 1.6.1 to rough edges people hit, then 1.7 to a command palette

- **Status:** Accepted
- **Date:** 2026-11-30
- **Related:** `docs/ROADMAP.md`, [0075](./0075-close-1-5-and-scope-1-6-to-things-a-visitor-sees.md), [0063](./0063-close-1-2-and-scope-1-2-1-to-dependency-housekeeping.md), [0077](./0077-a-sticky-button-bar-on-the-snippet-form.md), [0078](./0078-a-light-theme-and-a-theme-menu-in-the-header.md), [0083](./0083-one-helper-for-unavailable-buttons-a-lint-rule-and-a-safari-check.md)

## In plain English

1.6 is finished. The next milestone is 1.6.1, a patch release that fixes four small things people actually run into. After that comes 1.7, a command palette (⌘K) and keyboard shortcuts. Both end with a version bump, a tag, and a GitHub Release, like every milestone since 1.1.

## Context

1.6 was tagged `v1.6` on `31e4861` on 2026-11-27, and its GitHub Release went up after CI passed and Vercel deployed. That was the last 1.6 item, so on 2026-11-30 `/next` had nothing left to pick.

A *milestone* is a named set of work with a finish line. The roadmap's phases sit inside one, and `/next` picks work only from the current one. [0040](./0040-close-1-0-and-scope-1-1-to-two-demo-items.md) explains how Snippr uses them.

Claude offered three options, all from Parked:

1. **1.6.1: rough edges people actually hit.** Four small fixes:
   - Token dates on the Connect page in the reader's own time zone.
   - Toasts kept off the snippet form's Save on a short desktop window.
   - A `400` instead of a `500` for a `\u0000` character in a text field.
   - The folder `⋯` menu moved onto `useDisclosureMenu`.

   Cost: a few short sessions, no new dependency, and no migration expected. Claude recommended this one, to clear known bugs before a bigger feature starts.
2. **1.7: a command palette (⌘K) and keyboard shortcuts.** The biggest thing in Parked a visitor would notice, and it follows the keyboard work in 1.5 and 1.6. Cost: medium. It needs choices first: which shortcuts, what the palette can do, how it looks, and whether it needs a new dependency.
3. **1.7: MCP tokens.** A "last used" date on tokens and maybe an expiry, or OAuth for claude.ai's web connectors. Cost: the date needs a migration and a database write on every MCP request. OAuth is the largest item in Parked and touches the security model.

Claude recommended option 1, then option 2. Ryan replied: "yeah let's go with your suggestions here".

## Decision

**1.6.1 now, with the four fixes and a release. Then 1.7, the command palette.** Option 3 stays in Parked.

### Some terms

- A **patch** version is the last of the three numbers in a version like `1.6.1`. It goes up when things are fixed and nothing is added. "Releasing a version" in `docs/DEVELOPMENT.md` has the full convention. 1.2.1 was the last patch release ([0063](./0063-close-1-2-and-scope-1-2-1-to-dependency-housekeeping.md)).
- **`\u0000`** is the *null character*: a character with the code zero. It's invisible, and almost nobody types it, but it can arrive in pasted text or a hand-made API request. Postgres refuses to store it in a text column. For example, a snippet title of `"abc\u0000"` sent to `POST /api/snippets` would likely pass the input checks and then fail inside the database. The client would get a `500`, which means the server is at fault, when it should get a `400`, which means the request is.

### What's in 1.6.1, in the order `/next` will pick it up

- **Token dates in the reader's time zone.** `src/app/connect/page.tsx` formats each token's date in UTC on the server. In the evening in the Americas, a token made today says tomorrow. Snippet cards had the same bug and fixed it with `formatCreated` and `useTimeZone`, so the fix reuses theirs. First because it's the smallest and the shared code already exists.
- **A `400` for the null character.** Prove it first. The 2026-11-06 code review only suspected it. If a test shows Postgres does refuse it, the fix goes where the input is checked, so every route that takes text gets it.
- **Toasts off Save on a short desktop window.** Below about 710 pixels tall, the form's sticky button bar sits on the window's bottom edge. A toast in the bottom-right corner can cover Save. Only phones leave room for toasts today ([0077](./0077-a-sticky-button-bar-on-the-snippet-form.md)). How the fix looks is a choice for Ryan when `/next` reaches it, since it changes where toasts or the form sit on a laptop.
- **The folder `⋯` menu on `useDisclosureMenu`.** Move and Theme share that hook ([0078](./0078-a-light-theme-and-a-theme-menu-in-the-header.md)). The folder menu still has its own click-outside code, and that code closes the menu on `mousedown`. That's the pattern that broke Move and Theme in Safari ([0083](./0083-one-helper-for-unavailable-buttons-a-lint-rule-and-a-safari-check.md)), so this item starts by running the folder menu's tests in WebKit. The menu also holds a two-step Delete and a rename, so the switch needs care. Last because it's the largest of the four.
- **The release.** Move the version to `1.6.1`, tag it, and publish a GitHub Release. Ryan didn't mention it. Claude added it because Claude's offer was named "1.6.1", and every milestone since 1.1 has ended this way. If Ryan doesn't want a release, the item comes off the list.

### 1.7

1.7 is the command palette and keyboard shortcuts. It goes on the roadmap now so it isn't lost. Its choices are Ryan's, made when `/next` reaches it: which shortcuts, what the palette can do, how it looks, and whether to add a dependency or build it. It gets its own ADR then. 1.7 ends with a release too.

### The other Parked items

The other two suspicions from the 2026-11-06 review stay in Parked: pooled connections during a flood of creates, and `hashIp` with IPv6. Neither is something a person hits today.

## Consequences

- **Good:** Known bugs a member can see, like the date off by one day, are gone before a bigger feature lands.
- **Good:** No migration is expected in 1.6.1, so its commits can go straight to `main`.
- **Bad:** The command palette, the one thing a visitor would notice, waits a few more sessions.
- **Bad:** MCP OAuth and semantic search stay in Parked again.
- **Follow-ups:** The short-window toast fix and the command palette each get an ADR when Ryan makes their choices.
