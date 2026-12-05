# 0092. Close 1.7.2 and scope 1.8 to two small things a visitor sees

- **Status:** Accepted
- **Date:** 2026-12-05
- **Related:** `docs/ROADMAP.md`, [0007](./0007-dnd-kit-for-drag-and-drop.md), [0024](./0024-remote-mcp-server-with-personal-access-tokens.md), [0038](./0038-push-commits-with-a-migration-to-a-branch-first.md), [0056](./0056-archive-snippets-with-an-archivedat-column.md), [0067](./0067-recently-deleted-a-30-day-trash-emptied-when-the-library-loads.md), [0090](./0090-close-1-7-1-and-scope-1-7-2-to-testing-what-isnt-tested.md)

## In plain English

The next milestone, 1.8, does two small things a visitor can see. When someone tries to drag an archived card, which can't move, a short toast tells them why and what to do instead. And each MCP token on the Connect page shows when it was last used, so a forgotten one is easy to spot and revoke. Everything that needed deciding is decided here, so the work can start without questions.

## Context

1.7.2 shipped on 2026-12-05, tagged `v1.7.2` on `d5785f9`, with a [GitHub Release](https://github.com/RyanDanielWalker/snippr/releases/tag/v1.7.2). It added tests and no features ([0090](./0090-close-1-7-1-and-scope-1-7-2-to-testing-what-isnt-tested.md)), and it left nothing scoped after it.

During 1.7.2's Safari check, Ryan tried to drag a card in Archive, and it didn't move. That is on purpose ([0056](./0056-archive-snippets-with-an-archivedat-column.md)), but nothing on the page says so. He asked for it on the roadmap: "it might be cool to explore a functionality in which we have some type of user alert or tooltip if the card is clicked on and held as if the user were trying to drag the card, that's an interesting problem." Then he asked for the next milestone to be picked now, and not started: "We will not start in this session but I want to have something ready to go for the start of the next session."

Claude offered four directions: small polish (that hint, plus a "last used" date on MCP tokens), OAuth for MCP clients, semantic search with pgvector, or the hint alone as 1.7.3. Ryan picked small polish on 2026-12-05.

Why these two together: both are small, both are visible, and neither needs a new service or dependency. The token date was already in Parked, waiting on the cost of a database write on every MCP request. Decision 3 below deals with that cost.

Ryan asked for something ready to go, so each choice the items would otherwise stop on is made below, with its options. Claude made them. Any of them changes if Ryan says so before the work starts.

## Decisions inside the milestone

### 1. Where the drag hint appears

1. **A toast,** from the toast system the app already has (`src/components/Toaster.tsx`). It shows at the bottom of the screen, is read out by screen readers, goes away on its own, and already replaces a toast with the same message instead of stacking a copy (`addToast` in `src/lib/toasts.ts`). So a visitor who tries five times sees one toast, not five. No new component.
2. **A tooltip by the pointer.** It appears where the visitor is looking, which is nicer. But Snippr has no tooltip component, so it means writing one: placing it next to the pointer, keeping it on screen near the edges, and hiding it again. More code, for a message someone sees once.
3. **No message, only a cursor.** Archived cards already show a pointer cursor instead of the grab hand. That's the quietest choice, and it's what happens today. It says nothing about why the card won't move.

**Picked: option 1.** The copy:

- An archived card: "Archived snippets stay put. Unarchive this one to move it."
- A card in Recently deleted, which can't be dragged either ([0067](./0067-recently-deleted-a-30-day-trash-emptied-when-the-library-loads.md)): "Deleted snippets can't move. Restore this one first."

"Unarchive" and "Restore" are the labels on those cards' buttons, so the message names a button the visitor can see.

### 2. What counts as trying to drag

The hard part of the item is telling a drag attempt from a click. A click on a card's title opens its preview, and that must stay a click.

dnd-kit already makes this call for cards that can move. Its *sensor* watches the pointer and decides when a press becomes a drag. The rule it uses is called an *activation constraint*. Snippr's is `distance: 8` (`src/components/DashboardClient.tsx`): the pointer has to move 8 pixels with the button held before a drag starts. So a click that wobbles 2 pixels stays a click.

1. **The same rule: 8 pixels with the button held.** The hint fires exactly when a movable card would have started dragging. The 8 moves into a named constant in `src/lib/`, and both the sensor and the hint use it, so they can't drift apart.
2. **A hold with no movement, after a delay,** like half a second. That's closer to Ryan's words, "clicked on and held." But someone who presses and holds without moving isn't dragging yet, and the hint would fire for people who were only reading.
3. **Both.** Covers more cases, and costs a timer to start and clear on every press.

**Picked: option 1.** It matches what a drag is everywhere else in the app.

Details that follow from it:

- **Mouse and pen only.** On a touch screen, a finger drag scrolls the page, and no card drags by touch ([0007](./0007-dnd-kit-for-drag-and-drop.md)). A hint there would fire on every scroll that starts on an archived card. So a pointer whose `pointerType` is `"touch"` is ignored.
- **Once per press.** The hint fires the first time the pointer passes 8 pixels, and not again until the button is released and pressed again.
- **The card's buttons are left alone.** They already stop the press from reaching the card (`onPointerDown={(e) => e.stopPropagation()}` in `src/components/SnippetCard.tsx`), so pressing Unarchive or Edit never starts a hint.
- **The card stays not draggable.** dnd-kit's `disabled` stays on for archived and deleted cards. The hint is a plain pointer handler on the card, not a drag.
- **Keyboards and screen readers aren't affected.** Nobody drags from the keyboard (a card moves with its Move menu, [0073](./0073-move-a-snippet-from-a-move-menu-not-a-keyboard-drag.md)), so there is nothing to explain there.
- **Testing:** the distance check is a small function in `src/lib/` with unit tests. An end-to-end test in Chromium presses an archived card, moves the mouse 20 pixels, and sees the toast, then clicks the same card's title and sees the preview open with no toast.

### 3. How a token's last use is recorded

A token's last use needs a new column, `lastUsedAt`, on `ApiToken`. Empty means never used. Every MCP request already looks the token up by its hash. The question is how often to write.

1. **On every request.** The most exact. But it's a database write on every MCP call, and a client like Claude Code can make several calls a second while it works. That's the cost that kept this item in Parked.
2. **At most once an hour per token.** The lookup also returns `lastUsedAt`. If it's empty, or more than an hour old, the request writes the new time. Otherwise it writes nothing. The date shown is at most an hour behind, and the page shows a day, not a time, so nobody can see the difference.
3. **At most once a day.** Even fewer writes. But "Last used today" could be a day behind, and that's visible.

**Picked: option 2.** The write uses `after()` from `next/server`, which runs work once the response has been sent, so the MCP client never waits on it. If the write fails, it's logged and the request is unaffected: a missed date matters less than a failed tool call. The rule, "write if empty or more than an hour old," is a small function in `src/lib/` with unit tests. The write takes the token's id from the lookup, not from anything the client sends.

On the page, each token's line reads "Made Dec 1, 2026 · Last used Dec 5, 2026" or "Made Dec 1, 2026 · Never used", with the date in the reader's time zone, as "Made" already is.

### 4. The migration

The column is nullable, and nothing reads it until the code that uses it ships. So the code already live keeps working once the migration has run: it adds, and removes nothing. It's still a migration, so those commits go to a branch first, as [0038](./0038-push-commits-with-a-migration-to-a-branch-first.md) says, with the steps in "Changing the schema" in `docs/DEVELOPMENT.md`.

### 5. Token expiry stays parked

The Parked item said "a 'last used' date on MCP tokens, and maybe an expiry." Expiry is a different question: when tokens should stop working, whether a user picks the length, and what a client sees when its token runs out. The date helps answer it, because it shows how long real tokens go unused. So expiry stays in Parked as its own item.

### 6. Naming, and the release

1. **1.8.** A version number's middle part goes up when features are added, and both items are things a visitor sees.
2. **1.7.3.** Reads as fixes only, which these aren't.

**Picked: 1.8.** It ends with a version bump to `1.8.0`, a `v1.8` tag, and a GitHub Release, the same as 1.7.

## Consequences

- **Good:** a visitor who tries to drag an archived or deleted card learns why it won't move and which button to press.
- **Good:** a token nobody has used in months stands out on the Connect page.
- **Good:** next session starts on the first item with nothing to ask.
- **Bad:** one more pointer handler on the card, with its own idea of when a press becomes a drag. Sharing the 8-pixel constant with the sensor keeps the two in step.
- **Bad:** a migration, so one push in this milestone goes to a branch first.
- **Bad:** the last-used date is up to an hour behind. The page shows a day, so this doesn't show.
- **Follow-ups:** the roadmap's 1.8 section lists the items. Token expiry stays in Parked.
