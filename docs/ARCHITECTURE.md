# Architecture

This document describes how Snippr is put together **today**. For *why* it's built this way, follow the links to the [decision records](./adr/README.md). For what's changing next, see the [roadmap](./ROADMAP.md).

*Last reviewed: 2026-12-30 (after ADR 0105). The date is the last time this document was checked, and the ADR is the newest decision it covers.*

## The short version

Snippr is a single Next.js 16 application deployed on Vercel. Pages render on the server and read from a Supabase Postgres database through Prisma. The browser changes data by calling a small set of JSON endpoints in the same app. Two of those endpoints call the Anthropic API for AI search and AI-written descriptions. Users sign in with GitHub or Google through NextAuth, or start a 24-hour demo as a guest without signing in. MCP clients like Claude Code and Cursor reach the same library through an MCP server in the same app, signed in with a token the user makes, or, for an app that speaks OAuth, with one it gets after the user presses Allow. Every query that returns or changes a user's data is scoped to that user.

## System overview

```mermaid
flowchart LR
    Browser["Browser<br/>React client components"]
    MCPClient["MCP client<br/>Claude Code, Cursor"]

    subgraph Vercel["Vercel: snippr.dev"]
        Pages["Server Components<br/>/, /login, /dashboard, /connect, /oauth/authorize<br/>+ Server Actions: start the demo, answer an app"]
        API["Route Handlers<br/>/api/snippets, /api/folders, /api/tokens, /api/connections,<br/>/api/trash, /api/snippets/search, /api/snippets/describe"]
        MCP["MCP server<br/>/api/mcp"]
        Token["OAuth token endpoint<br/>/api/oauth/token"]
        Discovery["OAuth metadata<br/>/.well-known/*"]
        Auth["NextAuth<br/>/api/auth/*"]
    end

    DB[("Supabase Postgres<br/>via session pooler")]
    Claude["Anthropic API"]
    OAuth["GitHub and Google OAuth"]

    Browser -- "page requests" --> Pages
    Browser -- "fetch JSON" --> API
    Browser -- "sign in" --> Auth
    MCPClient -- "JSON-RPC + Bearer token" --> MCP
    MCP -- "Prisma" --> DB
    MCPClient -- "discovery" --> Discovery
    MCPClient -- "code or refresh token for tokens" --> Token
    Token -- "Prisma" --> DB
    MCP -- "messages.create" --> Claude
    Pages -- "Prisma" --> DB
    API -- "Prisma" --> DB
    API -- "messages.create" --> Claude
    Auth -- "Prisma adapter" --> DB
    Auth -- "OAuth redirect" --> OAuth
```

| Piece | What it does | Decision |
| --- | --- | --- |
| Next.js App Router | Serves pages and the API from one app | [0002](./adr/0002-nextjs-full-stack-on-vercel.md) |
| Prisma 5 + Supabase Postgres | Stores users, sessions, snippets, folders | [0003](./adr/0003-supabase-postgres-with-prisma-5.md) |
| NextAuth v4 | GitHub and Google sign-in, database sessions | [0004](./adr/0004-nextauth-database-sessions-and-account-linking.md) |
| Anthropic API | AI search and AI descriptions | [0005](./adr/0005-ai-features-as-synchronous-claude-calls.md) |
| dnd-kit | Drag snippets onto folders, Unorganized, and Archive | [0007](./adr/0007-dnd-kit-for-drag-and-drop.md) |
| Demo mode | Expiring guest users, no sign-in needed | [0012](./adr/0012-demo-mode-as-expiring-guest-users.md) |
| Shiki | Syntax highlighting: cards on the server, the preview modal in the browser | [0022](./adr/0022-highlight-cards-on-the-server.md) |
| zod | Checks every API request body | [0014](./adr/0014-validate-request-bodies-with-zod.md) |
| Prettier + sql-formatter | The snippet form's Format button, downloaded on the first press | [0080](./adr/0080-a-format-button-with-prettier-and-sql-formatter-loaded-on-first-press.md) |
| MCP SDK | The MCP server MCP clients connect to, signed in by token | [0024](./adr/0024-remote-mcp-server-with-personal-access-tokens.md) |

## How a request flows

### Loading the dashboard (read path)

1. The browser requests `/dashboard`.
2. `src/app/dashboard/page.tsx` is a **Server Component**: it runs only on the server. It calls `getServerSession(authOptions)`, which reads the session cookie and looks the session up in Postgres. No session means a redirect to `/login`.
3. It empties the user's trash (see "Recently deleted" under the data model), then loads their snippets and folders (with snippet counts) in parallel with `Promise.all`. The folders come from `folderStore.list`, which `library-store.db.test.ts` checks against a real Postgres. The snippets come from the page's own query, because it's the only place that wants deleted ones too. Then it highlights the start of each snippet's code with Shiki for its card ([0022](./adr/0022-highlight-cards-on-the-server.md)).
4. It passes that data as props to `DashboardClient`, a **Client Component** that runs in the browser and owns all the interactive state: search text, AI mode, selected folder, sidebar collapse, the phone folder drawer, the new-snippet modal, the command palette, the shortcut list, which card's preview is open, and drag state. Each `SnippetCard` draws its own preview and edit modals and owns the edit form's state. Whether its preview is open comes from the dashboard, so the command palette can open it too ([0086](./adr/0086-a-command-palette-and-four-shortcuts-built-on-our-own-hooks.md)).
5. `DashboardClient` is rendered to HTML on the server too, so the snippets arrive with the page, and then **hydrates** in the browser: React attaches its event handlers to that HTML instead of drawing it again. That only works if both renders produce the same markup, which is why `DndContext` has a fixed `id` ([0007](./adr/0007-dnd-kit-for-drag-and-drop.md)). So a remembered choice the first frame depends on lives in a cookie the server can read, not in `localStorage`: the theme ([0029](./adr/0029-remember-the-theme-in-a-cookie-and-highlight-code-in-both.md)), the collapsed sidebar (`src/lib/sidebar.ts`, read by the dashboard page), and a demo guest's checklist ([0049](./adr/0049-a-things-to-try-checklist-for-demo-guests-kept-in-a-cookie.md)). A snippet's created date has the opposite problem: it depends on the reader's time zone, which the server can't know. So `CreatedDate` renders it in UTC on the server and during hydration, and `useTimeZone` (built on `useSyncExternalStore`) renders it again in the browser's zone straight after. The markup matches, and a snippet saved at 9pm in New York still says the 15th, not the 16th. An access token's dates on the Connect page, when it was made, when it was last used, and when it stops, work the same way, through the same `CreatedDate`: the page sends the exact moment as an ISO string, like `2026-11-28T02:35:00.000Z`, and the browser picks the day. Until 1.6.1 the page formatted it in UTC on the server, so a token made at 9:35pm in California said the next day ([0084](./adr/0084-close-1-6-scope-1-6-1-to-rough-edges-then-1-7-to-a-command-palette.md)). `e2e/connect.spec.ts` checks one moment from both sides of the date line, in Kiribati (UTC+14) and American Samoa (UTC-11).

Filtering by folder and keyword search both happen **in the browser** over the snippets already loaded, and keyword search stays inside the open folder. The page loads archived snippets too, and `DashboardClient` keeps them out of every view except Archive, which sits in the sidebar's Library group under All snippets and Unorganized ([0056](./adr/0056-archive-snippets-with-an-archivedat-column.md), [0058](./adr/0058-group-the-archive-with-the-library-and-give-sidebar-rows-icons.md)). Deleted snippets work the same way, under a Recently deleted row below Archive ([0067](./adr/0067-recently-deleted-a-30-day-trash-emptied-when-the-library-loads.md)). Like Archive, that row shows only while it holds something. Before it reads anything, the page empties the trash: it purges this user's snippets deleted over 30 days ago (see "Recently deleted" under the data model). Only AI search makes a network call, and it always searches the whole library: you reach for it when you don't remember where something is, and the MCP server's search works the same way. While its results are up the heading reads "Whole library" instead of the folder's name, and picking a folder clears them. Its results are kept as ids and looked up in the loaded snippets, so they follow edits, moves, and deletes like the rest of the grid.

A view can lose its row in the sidebar. Unorganized, Archive, and Recently deleted hide when they reach zero, and a folder goes when it's deleted. When the open view's row goes, the view falls back to All snippets. `openRowIsGone` (`src/lib/open-view.ts`) checks this on every render, and `DashboardClient` changes only `selectedFolderId`. For example, with Shell open in the phone drawer, deleting Shell from its `⋯` menu shows All snippets once the refreshed folder list arrives without Shell. The drawer stays open, as it does when you delete any other folder, and AI results stay up, since they cover the whole library anyway. Until 1.7.1 the delete asked for All snippets the way a click on its row does. A click closes the drawer and clears AI results, so deleting the open folder did both ([audit](./audits/2026-12-01.md), finding 6). Checking on each render also covers a folder deleted in another tab.

Each snippet is a card, and a card is an `<article>` named by its title ([0072](./adr/0072-snippet-cards-are-articles-opened-by-a-title-button.md)). An article is an HTML element for a self-contained piece of a page, like a post in a feed. A screen reader announces it ("Debounce, article") and can jump from one card to the next. The title inside the card's heading is a button, and it opens the preview. Edit, Move, Copy, Archive, and Delete are buttons beside it. A click anywhere on the card opens the preview too: Enter or Space on the title fires a click, which bubbles up to the card's own `onClick`, so the keyboard and the mouse take the same path. The card used to be a button itself, because dnd-kit's `useDraggable` hands back `role="button"` and `tabIndex=0` for whatever you drag, which put the card's buttons inside a button. Now only the drag's pointer `listeners` go on the card, and dnd-kit's instructions for screen readers (`CARD_INSTRUCTIONS`) are attached to the title button. A test walks the dashboard's server-rendered HTML with `controlsInsideControls` and fails on any control inside another.

Dragging a card is the other way to change where a snippet lives. A **drop target** is a place on the page that accepts a dragged item, registered with dnd-kit's `useDroppable`. The sidebar has one for each folder, one for Unorganized, and one for Archive. When a card is let go over one, `DashboardClient` asks `dropAction` (`src/lib/card-drop.ts`) what that means, and gets back one of three answers. For example, a card in Frontend dropped on Shell is `move` to Shell's id, dropped on Unorganized is `move` to no folder, and dropped on Archive is `archive`. Dropped back on Frontend, it's `none`, and nothing is sent. A move or an archive is one `PATCH` with only the field that changes, then a toast ("Moved to Shell." or "Archived."). Unorganized and Archive hide while they're empty, so the sidebar shows them while a card is being dragged, and keeps them up until the dropped card has landed. Without that, the first drop on either would have nowhere to go. Recently deleted isn't a drop target, because a drop would delete without the two-step confirm ([0067](./adr/0067-recently-deleted-a-30-day-trash-emptied-when-the-library-loads.md)).

A drag needs a mouse. The other way to move a snippet is the card's Move button, which works from the keyboard, with a screen reader, and on a phone, where a finger drag scrolls the page ([0073](./adr/0073-move-a-snippet-from-a-move-menu-not-a-keyboard-drag.md)). Move (`src/components/MoveMenu.tsx`) is a *disclosure*: a button that shows and hides a list next to it, and says which with `aria-expanded`. The list holds Unorganized and then each folder, from `moveChoices` in `src/lib/card-drop.ts`, with the snippet's current place marked `aria-current` and a check mark. Opening it puts focus on the first place, Up and Down move between places, and Escape closes it and puts focus back on Move. That behavior lives in a hook, `useDisclosureMenu` (`src/components/useDisclosureMenu.ts`), which the theme picker and a folder's `⋯` menu use too. A *hook* is a function whose name starts with `use` that a component calls to get state and behavior. Here it hands back whether the list is open, refs for the button and the list, and the handlers for the keys, a click outside, and tabbing out. The component draws its own button and list. Each place's id is the drop id a drag onto that row would give. So a pick and a drop both go through `moveSnippet` in `DashboardClient`, which asks `dropAction` what to do and sends the same `PATCH`, with the same toast. For example, picking Shell in Debounce's list does exactly what dropping Debounce on the Shell row does. Move isn't on archived or deleted cards, which can't be dragged either, or when there are no folders.

Archived and deleted cards can't be dragged at all, on purpose ([0056](./adr/0056-archive-snippets-with-an-archivedat-column.md), [0067](./adr/0067-recently-deleted-a-30-day-trash-emptied-when-the-library-loads.md)). A visitor who tries gets a toast that says why and names the button that frees the card: "Archived snippets stay put. Unarchive this one to move it." or "Deleted snippets can't move. Restore this one first." ([0092](./adr/0092-close-1-7-2-and-scope-1-8-to-two-small-things-a-visitor-sees.md)). The hard part is telling a drag attempt from a click, since a click on the card opens its preview. dnd-kit already makes that call for cards that can move. Its *sensor* is the piece that watches the pointer, and its *activation constraint* is the rule for when a press becomes a drag. Snippr's rule is distance: the mouse has to move more than 8 pixels, in a straight line, with the button held. So a click that wobbles 2 pixels stays a click, and a press carried 20 pixels left is a drag. The 8 lives in one place, `DRAG_DISTANCE` in `src/lib/drag-hint.ts`, and both the sensor in `DashboardClient` and the hint read it. That way a card that can't move answers at exactly the point a card that can would have started to follow the pointer, and changing one changes both.

dnd-kit doesn't watch a card it calls `disabled`: it hands back no `listeners` for it. So the hint does its own watching, in `useDragHint` (`src/components/useDragHint.ts`). `SnippetCard` puts dnd-kit's listeners on a card that drags and the hint's `onPointerDown` on one that doesn't, never both. On a press, the hint checks `startsHint`: the main button of a mouse or a pen, never touch, since a finger moving across a card scrolls the page and would pop the hint on every scroll. Then it follows the pointer on the window, as dnd-kit does, and the first move for which `movedPast` says yes shows the toast. It stops watching moves until the button comes up, so one press shows one toast, and the toast queue merges repeats, so five tries leave one toast. A press that showed the hint and is let go over the card still makes a click. The card's click handler asks `swallowClick` first, so that click doesn't open the preview, the same as after a real drag, where dnd-kit swallows the click. The flag clears a tick after the button comes up, so a press let go somewhere else can't swallow a later click. The card's buttons stop their own presses from reaching the card, so pressing Unarchive or Restore never starts a hint, and keyboard users never meet it, since nobody drags from the keyboard. `e2e/demo.spec.ts` presses an archived card, carries it 20 pixels, and sees the toast and no preview, then clicks the title and sees the preview and no toast.

A folder's `⋯` in the sidebar opens the same kind of list, with Rename and Delete (`src/components/FolderMenu.tsx`). Opening it puts focus on Rename, Down moves to Delete, and Escape closes it, also in the phone drawer, where Escape would otherwise close the drawer. Delete takes two presses. The first arms it: the button turns into "Confirm delete", with a note above it saying what happens to the folder's snippets. The note is also the button's *description*: the button's `aria-describedby` holds the note's `id`, and a screen reader reads a description after the button's name. For example, "Confirm delete, button, Its 3 snippets move to Unorganized." Until 1.9.2 the two weren't tied together, so a screen reader user landing on the button heard only "Confirm delete". The link is there only while the note is, so a plain Delete has no description, and neither does an empty folder's Confirm delete. The first press adds the description while focus is already on the button, and screen readers differ on whether they read a change like that right away or only when you next land on the button. Tests can't tell, so on 2026-12-30 Ryan listened with VoiceOver, to this and to every other button that changes its words while you're on it, in both Safari and Chrome, and reported that it was all good ([0105](./adr/0105-close-1-12-and-scope-1-12-1-to-a-screen-reader-check-and-small-fixes.md)). The Mac had macOS 26.7.3, Safari 27.2, and Chrome 159.0.8154.113. Nobody has listened with NVDA on Windows, which is on the [roadmap](./ROADMAP.md) under Parked. The steps are under "Listening with a screen reader" in [DEVELOPMENT.md](./DEVELOPMENT.md). The second press deletes, and focus goes back to `⋯` until the folder leaves the list, then to the folder that took its place. Each press of `⋯` disarms Delete, so a menu closed after the first press opens with a plain Delete again. Until 1.6.1 this menu had its own code for closing, and none of the keys; moving it onto the hook gave it the same keyboard behavior as Move and Theme.

Five buttons ask for two presses like this, because what they do can't be undone: a folder's Delete, Delete forever, Empty, revoking a token, and disconnecting an app. The first press *arms* the button, changing its label to something like "Confirm delete", and only the second acts. They share one hook, `useConfirmPress` (`src/components/useConfirmPress.ts`), with its rules in `confirmPress` (`src/lib/confirm-press.ts`, tested with fake timers) ([0089](./adr/0089-one-press-twice-to-confirm-hook-with-no-timer-on-a-folders-delete.md)). Delete forever, Empty, Revoke, and Disconnect go back to their first label after 3 seconds without a second press. For example, press Empty, wait, and it says Empty again, so a stray press later can't empty anything. A folder's Delete has no timer, because its armed state shows the note about the folder's snippets, which takes longer than 3 seconds to read. Pressing `⋯` disarms it instead. A confirming press leaves the button armed while the work runs, and a failure disarms it.

A screen reader also hears what's happening during a mouse drag. dnd-kit's default lines read out the dragged item's id, and a card's id is its database id ("Picked up draggable item cm2…"). `dragAnnouncements` in `src/lib/card-drop.ts` replaces them with the snippet's title and the row's name: "Picked up Debounce.", "Over Shell.", "Dropped Debounce on Shell." Whether the move worked is left to the toast.

The sidebar can collapse to an *icon rail*, a 56px strip of squares, one per row, with each folder shown as its first letter ([0059](./adr/0059-collapse-the-sidebar-to-an-icon-rail.md)). For example, a folder named Shell becomes an "S" square whose tooltip says "Shell (2)". The squares are still drop targets, so dragging works the same with the sidebar collapsed. Renaming, deleting, and making folders wait for the full sidebar.

The open row is marked twice, once for the eye and once for a screen reader. The accent background is a CSS class, and a screen reader can't see a class. So the same button also carries `aria-current="true"`, an attribute that makes a screen reader say "current" after the button's name. For example, with Shell open, tabbing down the sidebar reads something like "All snippets 9, button", then "Shell 2, current, button". The exact words vary by screen reader. That matters most on All snippets, which has no heading above the cards to say where you are. It's on every row in the full sidebar, the phone drawer, and the rail. The value is `"true"` rather than `"page"`, because picking a row changes what the dashboard shows, not the URL.

Below the `md` width (768px) the sidebar is a drawer that slides over the cards, opened by the Folders button. While it's open it's a **dialog**, the same way the preview and the edit form are ([0071](./adr/0071-close-1-4-and-scope-1-5-to-accessibility.md)). For a screen reader, a dialog is a part of the page that has taken over until it closes. Three things make it one:

- **The role.** The drawer gets `role="dialog"`, `aria-modal="true"`, and the name "Folders", so VoiceOver says something like "Folders, dialog" as it opens.
- **Focus.** `useDialogFocus` moves focus onto the drawer when it opens and back to the Folders button when it closes.
- **An inert page.** `inertOutside` (`src/lib/dialog-focus.ts`) sets the HTML `inert` attribute on everything outside the drawer. An inert element can't be clicked, focused, or read by a screen reader. For example, before this a VoiceOver user could swipe past the last folder and land on the cards behind the dimmed backdrop. Now the swipe stops at the drawer's edge.

Two details differ from the preview. First, the drawer is the sidebar itself, one element at every width, because a second copy would register every folder as a drop target twice. So the dialog attributes are only set while it's open, and `useDialogFocus` takes an `open` flag instead of acting when the component mounts. Second, the dimmed backdrop sits beside the drawer instead of around it, so `inertOutside` would make it inert too, and a tap on it would stop closing the drawer. It carries a `data-backdrop` attribute, and `inertOutside` skips anything with one.

Escape closes the drawer, except while a folder name is being typed in it. There, Escape cancels the rename or the new folder, and marks the key press handled (`preventDefault`), so the drawer's Escape listener leaves it open. Before, one press did both.

### Changing data (write path)

```mermaid
sequenceDiagram
    participant UI as Client component
    participant RH as Route Handler
    participant NA as NextAuth
    participant DB as Postgres

    UI->>RH: fetch("/api/snippets", PATCH, JSON body)
    RH->>NA: getServerSession(authOptions)
    NA->>DB: look up SHA-256 of the cookie token
    DB-->>NA: session + user id
    RH->>DB: find snippet by id
    RH->>RH: snippet.userId === session user id?
    RH->>DB: update snippet where id and userId match
    RH-->>UI: 200 + updated snippet
    UI->>UI: router.refresh()
```

PATCH is a partial update: fields the request leaves out stay as they are, and `folderId: null` is how you move a snippet to Unorganized. The request schema handles both (`src/lib/schemas.ts`).

`router.refresh()` asks Next.js to re-run the Server Components for the current page and send down fresh data, without a full page reload and without losing client state like the open sidebar. That's how the dashboard picks up changes: the client never edits its own copy of the list.

### The second `startTransition`

Ten places in `src/components/` call `startTransition` twice: once around the whole save, and again around the last few updates after the `await`. Each of them points here. They are `SnippetFormModal`, `useDeleteSnippet`, `useArchiveSnippet`, `useRestoreSnippet`, `EmptyTrashButton`, `DashboardClient`'s drag-and-drop move, two in `FolderSidebar` (saving a folder and deleting one), and two in `ConnectClient` (making a token and revoking one).

A *transition* is React's way to mark an update as one that can wait. `useTransition` gives back a function to start one and a flag that is `true` while it runs. Snippr uses the flag for pending labels. For example, the Delete button reads "Deleting..." while `deleting` is `true`. When the function you pass to `startTransition` is `async`, the flag stays up until the function finishes and the updates it made have rendered.

The catch is that React can only tell which updates belong to the transition up to the first `await`. Anything after the `await` runs later, from a resolved promise, and by then React has lost track of the transition it came from. So those updates count as ordinary ones, and React renders them right away. React documents this as a known limitation, with the second wrap as the workaround ([React's `useTransition` troubleshooting](https://react.dev/reference/react/useTransition#react-doesnt-treat-my-state-update-after-await-as-a-transition), and Next's own guide in `node_modules/next/dist/docs/01-app/02-guides/interactive-apps.md`).

Here is what that does to a save, without the second wrap:

```ts
startSaving(async () => {
  const result = await callApi("/api/snippets", "POST", body);
  if (!result.ok) return setError(result.error);
  onClose();         // ordinary update: the modal closes now
  router.refresh();  // a transition: the new list arrives a moment later
});
```

`router.refresh()` is a transition already, because Next wraps it in one (`refresh` in `node_modules/next/dist/client/components/sequential-router-queue.js`). Our own updates beside it are the problem. `onClose()` renders first, so the modal and its "Saving..." label disappear, and the list still shows without the new snippet. A moment later the refreshed list arrives. It's the same with a toast: "Moved to Recently deleted." would show while the card is still on screen.

Wrapping those last lines in a second `startTransition` makes them part of a transition again. They wait and render with the refreshed list, as one change:

```ts
startSaving(() => {
  onClose();
  router.refresh();
});
```

Updates *before* the `await` don't need it, and neither does a failure. An error message or an error toast should show at once, and there's no refresh for it to wait for. That's why each of the ten handles a failed request before the second wrap, outside it.

When React learns to carry a transition across an `await`, the second wraps can go. Until then, a new save that ends in `router.refresh()` should do the same and point here.

### Authorization model

Every Route Handler follows the same pattern. For snippets and folders it lives in `src/lib/snippets.ts` and `src/lib/folders.ts`, which get the database passed in as a store, so each step is tested against an in-memory one with two users; the route files only connect them to NextAuth and Prisma ([0018](./adr/0018-route-handler-logic-in-lib-with-a-store.md)). The AI handlers work the same way, in `src/lib/ai-search.ts` and `src/lib/ai-describe.ts` ([0023](./adr/0023-one-ai-module-on-claude-haiku.md)). The steps:

1. **Who are you?** Resolve the session from its cookie, or, for the MCP server only, the user from its token ([0024](./adr/0024-remote-mcp-server-with-personal-access-tokens.md)). No user id means `401`.
2. **Is it the right shape?** Check the body against its zod schema (`src/lib/schemas.ts`). Wrong types, missing fields, oversized fields, or malformed JSON mean `400` with an `error` message. Fields the schema doesn't list are dropped, so a body can't set `userId` ([0014](./adr/0014-validate-request-bodies-with-zod.md)). No string field accepts the *null character*, `\u0000`: the character with code zero. It's invisible and nobody types it, but it can turn up in pasted text or a hand-made request, like a title of `"abc\u0000"`. Postgres refuses it in any text value, in a lookup by id as well as a write. So before 1.6.1 such a request passed this step and then failed in the database as a `500`. Now every string in `schemas.ts` is built on one helper, `text`, that answers `400` with a message naming the field, like "The title has an invisible null character (\u0000) in it." `get_snippet`'s id doesn't come in a body, so `getSnippet` runs the same id check itself. `src/lib/unstorable-text.db.test.ts` shows Postgres refusing it and the handlers answering `400` ([0084](./adr/0084-close-1-6-scope-1-6-1-to-rough-edges-then-1-7-to-a-command-palette.md)). Search and describe send their text to Claude, not Postgres, but they get the same rule, so it's one rule for every field. `text` also refuses a *lone surrogate*. JavaScript stores an emoji like 😀 as two halves, called surrogates, that only mean something together, and JSON can carry one half alone, like `"a\ud83db"`. Prisma's client throws on that before the query is sent, which was another `500`. `isWellFormed()` is false for such a string, so the request gets a `400` saying the field has "a broken character in it, half of an emoji or symbol". Replacing the half with � would have saved the snippet, but it would quietly change what was sent, so Ryan chose refusing it (2026-11-30, recorded on the roadmap).
3. **Is it yours?** For a record addressed by id, load it and compare its `userId` to the session's, or look it up by id and `userId` together, as revoking a token and `get_snippet` do. Mismatch or missing means `403`.
4. **Do the work,** scoped by `userId`. Updates and deletes match on both the id and the `userId` (`where: { id, userId }`), so the database refuses someone else's row even if step 3 was skipped or the row changed hands in between. A write that matches nothing is the same `403`.

One exception to that order: making a token refuses a demo guest with `403` before it reads the body, since no body could make that request acceptable.

One route is outside the pattern: the OAuth token endpoint, `/api/oauth/token`. An app calls it to *get* a token, so there's no session or token to start from. The code or refresh token in the body is the proof, and the user comes from the row it matches. See "Trading a code for tokens" below.

Two more have no user at all: the OAuth discovery documents under `/.well-known/`. They say where Snippr's consent page and token endpoint are, which is the same for everyone and holds nothing of anyone's. See "Discovery" under "MCP server".

Lists are always filtered with `where: { userId }`, so one user can never see another's data. No route hands out a list, though. The dashboard and Connect pages render on the server, so they read the database directly, and `/api/snippets`, `/api/folders`, `/api/tokens`, and `/api/connections` only take changes. A `GET` to one gets a `405`, the status for "this address exists, but not for that method", which Next sends when a route file has no `GET`. The first three had one until 1.9.2. Nothing called them, so they were code to keep correct for nobody ([0098](./adr/0098-close-1-9-1-and-scope-1-9-2-to-the-oauth-audits-other-findings.md), decision 3). An MCP client reads snippets through its own tools. Foreign keys in a request body get the same rule: when a snippet is created or updated, its `folderId` must be null, left out, or a folder you own, or the request gets a `403` (`src/lib/folder-ownership.ts`; history in [0006](./adr/0006-folders-as-optional-one-to-many.md)). On create the cap comes first, so a full library answers `409` before the folder is checked.

Creating a snippet when the library is full returns `409`: 50 snippets for members, 10 for demo guests ([0013](./adr/0013-snippet-cap-of-50-for-members-and-10-for-guests.md)). Archived snippets count toward it ([0056](./adr/0056-archive-snippets-with-an-archivedat-column.md)). Deleted ones don't, so deleting makes room straight away ([0067](./adr/0067-recently-deleted-a-30-day-trash-emptied-when-the-library-loads.md)). Restoring one adds it back, so a restore is also `409` while the library is full, and takes the same lock as a create. The count and the insert run in one transaction behind a per-user advisory lock, so parallel creates (from an MCP client, say) can't slip past it ([0025](./adr/0025-serialize-snippet-creates-per-user-with-an-advisory-lock.md)). Folders work the same way, with the same numbers ([0014](./adr/0014-validate-request-bodies-with-zod.md)), and MCP tokens stop at 10. Both take the same kind of lock, each with its own key prefix (`src/lib/create-lock.ts`), so a user's folder creates never wait on their snippet ones. Field limits (200-character titles, 20,000 characters of code, and so on) are listed in 0014 and kept in `src/lib/field-limits.ts`, which the UI imports too.

Tags lose their repeats in the same step. The schema runs `uniqueTags` (`src/lib/tags.ts`) on the list, so `react, hooks, react` typed in the form, or sent by an MCP client, saves `react, hooks`: each tag once, where it first appeared. Tags are trimmed first, so ` react` is a repeat too. A repeat means the same text exactly, so `React` and `react` are two tags. It runs before the 20-tag limit is counted, so a repeat never takes a place. The card and the preview run `uniqueTags` again before drawing, because each tag chip uses the tag as its React *key*. A key is how React tells the items of a list apart from one render to the next. For example, given `["react", "react"]`, React can't tell which chip is which, so the browser logs a warning and an edit can redraw the wrong chip. A snippet saved before the schema dropped repeats can still hold one, and drawing it once fixes that without a script to clean the rows up (2026-12-01 audit, finding 5).

### Errors

Every error from Snippr's own handlers is `{ error: string }` with a status code: the status is for programs, the message is for people and is shown as is ([0017](./adr/0017-one-error-shape-shown-inline.md)). Each handler except NextAuth's and the OAuth token endpoint, which has to answer in OAuth's own shape, is wrapped in `withErrors` (`src/lib/api-errors.ts`), so anything that throws is logged on the server and answered with `500`, or `502` when the Claude call failed, instead of Next's empty `500`. The exception to the shape is a malformed MCP request: the MCP SDK answers it in JSON-RPC's own error shape (`{ jsonrpc, error: { code, message }, id }`) before any tool runs.

| Status | Meaning |
| --- | --- |
| `400` | The body is the wrong shape |
| `401` | Not signed in |
| `403` | The record is missing or someone else's, or a demo guest tried to make a token |
| `409` | The library, the folder list, or the token list is full |
| `429` | Too many AI calls this hour, with `Retry-After` |
| `500` | Something broke on our side |
| `502` | Claude didn't answer |

Pages follow the same idea. A page or Server Action that throws shows `src/app/error.tsx`: Snippr's words, a **Try again** that re-fetches the page from the server, a link home, and the error's `digest`. In production Next hides a server error's message from the browser and sends that hash instead; it matches the error's line in Vercel's logs. The page never shows the message, since a client-side error's message can hold anything. The root layout sits above `error.tsx`, so an error there falls through to Next's built-in `global-error`; the layout only loads fonts and metadata and reads the theme cookie, which falls back to the default theme on any value it doesn't know, so that's an accepted gap.

In the browser, components call the API through `callApi` (`src/lib/api-client.ts`), which returns the data or a message to show. Errors you can fix show next to whatever was being done. Things that happen out of sight, like a drag to a folder or a finished delete, show a toast instead ([0021](./adr/0021-hand-rolled-toasts-for-what-happens-out-of-sight.md)).

A toast can carry one button, called an *action*. The only one so far is Undo after a delete ([0070](./adr/0070-one-press-delete-with-undo-and-an-empty-button.md)). For example, `toast("Moved to Recently deleted.", "info", { label: "Undo", run })` shows the message with an Undo button, and pressing it closes the toast and calls `run`. The rules for it live in `src/lib/toasts.ts`, with tests. A plain info toast stays 4 seconds. One with a button stays 8, since there has to be time to read it and then reach the button. Its timer also pauses while the pointer is over it or focus is inside it, and starts again from the top when both leave. Toasts with the same text are normally merged into one, so five failed drags show one toast. Toasts with a button never are, because merging two Undo toasts would lose the first one's Undo. Focus doesn't move to a toast, so a keyboard user may not reach Undo in time. Restore in Recently deleted is the way back that doesn't depend on timing. When a toast leaves with focus in it, focus goes to the next toast's ✕, or back to the page (see "Keyboard focus" below, [0088](./adr/0088-when-a-toast-leaves-focus-goes-to-the-next-toast-or-back.md)).

On a phone, toasts span the bottom of the screen, which is where the preview and the edit form keep their buttons. So below 640px those dialogs, and the folder drawer, leave 6rem of room at the bottom, and a toast lands there instead of on a button ([0074](./adr/0074-leave-room-for-toasts-at-the-bottom-of-phone-dialogs.md)). The room is one Tailwind class, `TOAST_ROOM` in `src/lib/toasts.ts`: `max-sm:pb-24`, meaning 6rem of bottom padding only below the `sm` width. For example, right after deleting a snippet from its preview, the "Moved to Recently deleted." toast shows for 8 seconds. If you open another snippet in that time, its Edit and Delete sit above the toast and can be tapped at once. The edit form is taller than a phone screen and scrolls, so its buttons sit in a *sticky* bar ([0077](./adr/0077-a-sticky-button-bar-on-the-snippet-form.md)). Sticky means it scrolls with the form until it reaches the bottom edge, then stays there while the fields scroll under it. On a phone that edge is 6rem up, because the form's scroll area ends there. That's `TOAST_ROOM_EDGE`, the same room as an edge instead of padding. So Save and Delete are tappable the moment the form opens, even with a toast up. The form needs room on a laptop too, though the other dialogs don't ([0085](./adr/0085-leave-room-for-toasts-below-the-snippet-form-on-every-screen.md)). There a toast sits in the bottom-right corner, 384px wide, and on a window narrower than about 1520px that's where Save is. On a short window the form doesn't fit, so its bar would stick to the window's bottom edge, under the toast. So `TOAST_ROOM_EDGE` is `bottom-24 sm:bottom-20`: 6rem up on a phone and 5rem up from 640px wide, at every height. 5rem clears a toast whose message wraps to two lines. For example, on a 1366x657 laptop window, right after a delete, the form opens with its bar 80px above the bottom and the toast in the strip below it. On a tall window the form just sits 40px above center. The room applies at every height rather than only on short windows, because the form's height changes with what's in it, and a height cutoff would have to keep up. The scroll area has no bottom padding, because Chromium sticks a sticky box above its scroller's padding and fields would show through the gap. It also has `scroll-pb-20`, which tells the browser the bottom 5rem is covered, so tabbing to the last field stops it above the bar instead of behind it. A failed save or delete shows its error inside the bar, above the buttons, because you can press Save without scrolling and an error at the end of the form would be out of sight.

## Data model

```mermaid
erDiagram
    User ||--o{ Account : "signs in via"
    User ||--o{ Session : "has"
    User ||--o{ Snippet : "owns"
    User ||--o{ Folder : "owns"
    User ||--o{ AiUsage : "is counted in"
    User ||--o{ ApiToken : "connects with"
    User ||--o{ OAuthConnection : "allows"
    OAuthConnection ||--o{ OAuthCode : "starts from"
    OAuthConnection ||--o{ OAuthToken : "holds"
    Folder |o--o{ Snippet : "groups"

    User {
        string id PK
        string email UK
        string name
        string image
        datetime guestExpiresAt "set only for demo guests"
    }
    DemoStart {
        string ipHash PK "HMAC of the visitor's IP"
        datetime windowStart PK "start of the hour"
        int count
    }
    GuestAiDay {
        datetime day PK "midnight UTC"
        int count "AI calls by all guests that day"
    }
    GuestAiAddressDay {
        string ipHash PK "HMAC of the visitor's IP"
        datetime day PK "midnight UTC"
        int count "guest AI calls from that address"
    }
    Account {
        string id PK
        string userId FK
        string provider "github or google"
        string providerAccountId
    }
    Session {
        string id PK
        string sessionToken UK "SHA-256 of the cookie"
        string userId FK
        datetime expires
    }
    Folder {
        string id PK
        string name
        string userId FK
    }
    ApiToken {
        string id PK
        string name
        string tokenHash UK "SHA-256 of the token"
        string scope "default snippets"
        string userId FK
        datetime lastUsedAt "null until an MCP request uses it"
    }
    OAuthConnection {
        string id PK
        string clientId "address of the app's document"
        string clientName
        string scope
        string userId FK
        datetime lastUsedAt "null until an MCP request uses it"
    }
    OAuthCode {
        string id PK
        string codeHash UK "SHA-256 of the code"
        string codeChallenge "PKCE"
        string redirectUri
        string resource
        datetime expiresAt
        datetime usedAt "null until traded"
        string connectionId FK
    }
    OAuthToken {
        string id PK
        string tokenHash UK "SHA-256 of the token"
        enum kind "ACCESS or REFRESH"
        string resource
        datetime expiresAt
        datetime usedAt "refresh only, null until replaced"
        string connectionId FK
    }
    AiUsage {
        string userId PK, FK
        string bucket PK "describe or search"
        datetime windowStart PK "start of the hour"
        int count
    }
    Snippet {
        string id PK
        string title
        string code
        string language
        string_array tags
        string description
        string userId FK
        string folderId FK "nullable"
        datetime archivedAt "nullable"
        datetime deletedAt "nullable"
    }
```

- **Deleting a user** cascades to everything they own.
- **Deleting a folder** sets `folderId` to null on its snippets. Code is never deleted as a side effect. Active snippets land in Unorganized. Archived ones stay archived, now without a folder, so unarchiving one puts it in Unorganized. The armed Delete in the folder's menu names both counts, for example "Its 3 snippets move to Unorganized. Its 2 archived snippets stay archived, without a folder." The folder's count in the sidebar is active snippets only, so `DashboardClient` counts the archived ones per folder from the snippets it already has and passes them to `FolderSidebar` (`archivedCountsByFolder` in `src/lib/folder-delete.ts`, [0065](./adr/0065-close-1-2-1-and-scope-1-3-to-finishing-the-archive.md)).
- **Deleting a snippet** is a *soft delete*: it sets `deletedAt` instead of removing the row, and the snippet moves to Recently deleted. See "Recently deleted" below the list.
- **Archiving a snippet** sets `archivedAt` to the time it happened, and unarchiving sets it back to null. An archived snippet keeps its folder, still counts toward the snippet cap, and is left out of the library views, folder counts, and AI search ([0056](./adr/0056-archive-snippets-with-an-archivedat-column.md)). There are two ways to archive: the Archive button on a card or in the preview, and dropping a card on the sidebar's Archive row ([0065](./adr/0065-close-1-2-1-and-scope-1-3-to-finishing-the-archive.md)). Both send the same `PATCH` with `archived: true`. Unarchive is a button only, since an archived card can't be dragged.
- `AiUsage` counts AI calls per user, endpoint, and hour for rate limiting ([0011](./adr/0011-rate-limit-ai-endpoints-in-postgres.md)).
- `GuestAiDay` counts the AI calls of all demo guests together, one row per UTC day. It isn't linked to any user, so deleting an expired guest can't lower the count ([0046](./adr/0046-a-shared-daily-ceiling-on-demo-ai-calls.md)). Its rows are kept, as a record of demo use.
- `GuestAiAddressDay` counts demo guests' AI calls per hashed IP and UTC day. Rows from earlier days are deleted whenever a demo starts ([0047](./adr/0047-give-each-address-a-share-of-the-demo-ai-ceiling.md)).
- `ApiToken` holds the personal access tokens MCP clients sign in with, as a SHA-256 of each token, never the token itself ([0024](./adr/0024-remote-mcp-server-with-personal-access-tokens.md)). `lastUsedAt` is when an MCP request last signed in with the token, kept to within an hour, and empty until one has ([0092](./adr/0092-close-1-7-2-and-scope-1-8-to-two-small-things-a-visitor-sees.md)). The MCP section below explains how it's written. A token stops working 90 days after that date, or after `createdAt` if it's never been used ([0104](./adr/0104-close-1-11-1-and-scope-1-12-to-personal-tokens-that-expire.md)). There's no column for it, since it's worked out from the two dates ("When a personal token stops", below). `scope` is what the token may do, in the same two words a connected app's scope uses: `snippets` may save, `snippets:read` may not ([0102](./adr/0102-close-1-10-and-scope-1-11-to-read-only-personal-tokens.md), decision 1). The column was added in 1.11 with the default `snippets`, so every token made before it went on saving. "What a token or connection may do", below, says how it's used.
- `OAuthConnection`, `OAuthCode`, and `OAuthToken` are for apps that connect through OAuth instead of a pasted token. The consent page and the token endpoint write them, and `/api/mcp` signs apps in with them. See "OAuth connections" below.
- `DemoStart` counts demos started per IP and hour. It isn't linked to any user ([0012](./adr/0012-demo-mode-as-expiring-guest-users.md)).
- `User.email` is stored lowercase ([0010](./adr/0010-store-emails-lowercased.md)). Besides its plain unique index, a second unique index on `lower(email)` makes the database refuse two users whose emails differ only in capital letters, in case a write ever skips the app's lowercasing. Prisma's schema can't describe an index on an expression, so it exists only in the migration `20261116203530_unique_lowercase_email`, with a comment in `schema.prisma` pointing at it. A `test:db` test (`src/lib/email-case.db.test.ts`) checks it ([0060](./adr/0060-refuse-case-only-duplicate-emails-with-a-unique-index-on-lower-email.md)).
- `Account`, `Session`, and `VerificationToken` are the standard NextAuth adapter tables. `VerificationToken` is unused because there's no email sign-in.
- `Session.sessionToken` holds the SHA-256 of the token in the browser's cookie, not the token itself, so a row read from the database can't be pasted into a cookie. The column keeps NextAuth's name because the Prisma adapter reads it by that name. Every write goes through `hashSessionToken` in `src/lib/session-tokens.ts`; see [Authentication](#authentication) ([0061](./adr/0061-store-session-tokens-as-their-sha-256.md)).
- Every foreign key column has an index, since Postgres doesn't add one for the referencing side. A `test:db` test (`src/lib/foreign-key-indexes.db.test.ts`) fails if a new relation arrives without its `@@index`.
- Every table has row-level security on, with no policies. Postgres then refuses every ordinary role except the table's owner, and the app connects as the owner. Superusers and Supabase's `service_role` key still bypass it, so what this closes off is the Data API's public key, even if the API were turned on. A `test:db` test (`src/lib/row-level-security.db.test.ts`) fails if a new table forgets it ([0037](./adr/0037-turn-on-row-level-security-with-no-policies.md)).
- Schema changes are SQL migrations in `prisma/migrations/`, starting from a baseline of the schema as it stood in October 2026. Production builds apply new ones before building the app ([0016](./adr/0016-apply-migrations-in-the-production-build.md)).

### OAuth connections

1.9 added OAuth, so that claude.ai can connect to Snippr with an Allow button instead of a copied token ([0093](./adr/0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md)). It has seven pieces: the tables with their store (`src/lib/oauth-store.ts`), the check on which apps may ask (`src/lib/oauth-clients.ts`), the consent page with Allow and Deny (`/oauth/authorize`), the token endpoint (`/api/oauth/token`), `/api/mcp` accepting the tokens it gives out ("Two kinds of token", under "MCP server"), the Connect page's list of connected apps with Disconnect, and discovery, which is how an app finds all of the above from `/api/mcp`'s address alone ("Discovery", under "MCP server"). `e2e/oauth.spec.ts` runs the whole path, from discovery to Disconnect. The real claude.ai and Claude Code both connected to snippr.dev on 2026-12-10, the first try after the deploy, with no change to the trusted hosts (the roadmap's 1.9 section has the details).

There are three tables, each below the one before:

- **A connection** is one app you allowed. Every press of Allow makes its own, so Claude Code on a laptop and on a desktop are two connections, and disconnecting one leaves the other working ([0094](./adr/0094-one-oauth-connection-per-allow.md)). Disconnecting is deleting the row: its code and tokens go with it, so the app's next request is refused.
- **A code** is what Allow hands the app: a secret that lasts 60 seconds and works once. The app trades it for tokens. The row also holds the *PKCE challenge*, a hash of a second secret that only the app knows. Someone who steals the code from the address bar can't trade it without that secret.
- **A token** is either an *access token*, which the app sends with each request for an hour, or a *refresh token*, which it trades for a new pair when the hour is up. A refresh token lasts 30 days and also works once.

Codes and tokens are stored as SHA-256 hashes, like personal tokens, so a leaked row can't be used to sign in. `resource` is the address a token is good for, which will always be `/api/mcp`'s. The store copies it from the code to its tokens, and from each refresh token to the next pair, so nothing along the way can change it.

**A used secret is kept, not deleted.** `usedAt` records when a code was traded or a refresh token replaced, and the row stays until it expires. For example, an app trades refresh token A for B. If A shows up again, someone else may have a copy. Because A's row is still there with `usedAt` set, Snippr can tell that apart from a made-up token. The token endpoint answers it by deleting the whole connection. It could also be the app itself, trying again because the reply with B got lost. Snippr can't tell the two apart, so it takes the safe side, and the cost is pressing Allow again.

**One trade at a time.** `tradeCode` and `rotateRefreshToken` each run in a transaction that starts by locking the connection's row (`SELECT ... FOR UPDATE`). A second transaction that wants the row waits for the first to finish. So if two requests bring the same refresh token at once, one gets new tokens and the other gets `false`. A disconnect waits its turn too, then deletes whatever the refresh just stored. `oauth-store.db.test.ts` sends 10 trades at once and checks that one wins. It also runs a disconnect against a refresh 40 times, each slightly later than the last, and checks that neither throws and no token is left.

**Cleaning up needs no scheduled job.** Each trade deletes that connection's expired codes and tokens. A connection with no code left to trade and no refresh token left to use can never work again: the app never finished connecting, or it went 30 days unused. `list` leaves those out, and the user's next Allow deletes them.

#### Which apps may ask

Before the consent page can say "Allow Claude Code to use your snippets?", Snippr has to know that the request really describes Claude Code, and that the answer will go back to it. `checkClient` in `src/lib/oauth-clients.ts` takes the two things a request claims, a *client id* and a *return address*, and gives back the app's id and name, or the reason it was refused.

The client id is a web address, and the app describes itself in a JSON document there. This is called a *Client ID Metadata Document*. Claude Code's, at `https://claude.ai/oauth/claude-code-client-metadata`, says in part:

```json
{
  "client_id": "https://claude.ai/oauth/claude-code-client-metadata",
  "client_name": "Claude Code",
  "redirect_uris": ["http://localhost/callback", "http://127.0.0.1/callback"]
}
```

The checks run in this order, and the first failure stops the rest:

1. **The address, before anything is fetched.** It must be HTTPS, on a host in `TRUSTED_CLIENT_HOSTS`, which is only `claude.ai` today. Anyone can put any client id in a link. If Snippr fetched whatever it was given, a stranger could point it at an address only a server can reach, which is called *server-side request forgery*. With a list, there's nothing to point. A host covers only itself: `files.claude.ai` and `claude.ai:8443` are refused. The address must also be in its normal form already, so `https://claude.ai/a/../b` is refused instead of being read as `https://claude.ai/b`. The standard compares client ids letter by letter, so each app should have one spelling.
2. **The fetch.** It gets 5 seconds and 5 KB, which is the limit the standard suggests (the real document is 317 bytes). Redirects aren't followed, since one could lead off the list. The answer must be a `200` with a JSON content type, which keeps out an ordinary web page on a trusted host. Nothing is cached, so a change to a document counts straight away, at the cost of one small request per check.
3. **The document.** The SDK's `OAuthClientMetadataSchema` checks the general shape. Snippr adds that `client_id` must equal the address it came from, so a copy of the document somewhere else can't pass as the original. The name must be there, at most 100 characters, with no invisible ones. And the app must be able to connect the one way Snippr offers: a code, with no client secret or key.
4. **The return address.** It must be one of the document's `redirect_uris`, letter for letter, and either HTTPS or on your own computer. This is the check that stops a code from being sent to someone else. The one exception is the port on `http://localhost` and `http://127.0.0.1`. Claude Code listens on whichever port is free, so `http://localhost:3118/callback` matches `http://localhost/callback`. `http://localhost:1@evil.example/callback` doesn't: the `localhost:1` before the `@` is read as a username and password, and the address goes to `evil.example`.

**A refusal has a reason, for the page, and a detail, for the log.** The reasons are `invalid-client-id`, `untrusted-host`, `unreachable`, `invalid-document`, and `invalid-redirect-uri`. Only `unreachable` is worth trying again: it means a timeout, a dropped connection, a `429`, or a `5xx`. Each refusal is logged as "Refused an OAuth client:" with the client id. That's how a missing host gets noticed, since Anthropic doesn't publish the address of claude.ai's own document.

**What this doesn't prove.** Client ids aren't secret, so anyone can send Claude Code's. The check means that a code can only go where Claude Code's document says. For a `localhost` address, that's whichever program on your computer is listening, which is why the consent page says so in words.

The tests use a fake fetch for each refusal. Three more use the real one against a small local server, because a fake can't show that a redirect isn't followed or that a stalled answer is given up on.

#### The consent page

An app connects by sending your browser to `/oauth/authorize` with its request in the address. Split over lines, and without the encoding, Claude Code's looks like this:

```text
/oauth/authorize
  ?client_id=https://claude.ai/oauth/claude-code-client-metadata
  &redirect_uri=http://localhost:3118/callback
  &response_type=code
  &code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM
  &code_challenge_method=S256
  &resource=https://snippr.dev/api/mcp
  &scope=snippets
  &state=xyz
```

The page (`src/app/oauth/authorize/page.tsx`) shows one of four things, checked in this order:

1. **Not signed in:** it sends you to `/login` and back. A demo guest is told the demo can't connect apps, with a button that leaves the demo and signs in. This comes first so that only a member's visit makes Snippr fetch anything.
2. **An app or return address that fails `checkClient`:** an error page that says why and shows the client id. It's never a redirect, because the only place to redirect to is the address that just failed.
3. **20 connected apps already:** it says so, with a link to the Connect page and no Allow ([0095](./adr/0095-cap-connected-apps-at-20-and-refuse-at-the-limit.md)).
4. **Otherwise, the question:** "Allow Claude Code to use your snippets?", what the app can do, whether it may save ("Whether it may save", below), where the answer will go, and which account you're signed in to.

If the app is known but the rest of its request is wrong, you don't see a page at all. You go straight back to the app with an error code it can read, like `invalid_target` when `resource` isn't `/api/mcp`. `checkRequest` in `src/lib/oauth-authorize.ts` makes these decisions. A parameter given twice is refused, so that two pieces of code can't each read a different copy.

**Whether it may save.** An app that asked for the scope `snippets` wants to search, read, and save. The page doesn't take that as settled. It says the app can search and read, then shows a checkbox, "Let it save new snippets", which starts ticked ([0099](./adr/0099-close-1-9-2-and-scope-1-10-to-a-read-only-connection.md), decision 2). Untick it and the connection can only search and read. It starts ticked because the app asked to save, saving is half of what it's for, and all it can do with that is add snippets, never edit or delete one. The cost is that someone who doesn't read the page gives the wider access.

The choice is on Snippr's page because the app won't offer one. The `401` that starts all this names `snippets`, and Claude asks for whatever the `401` names. An app that asks only for `snippets:read` gets no checkbox, since there's nothing to choose, and the page says "It can't save, edit, or delete any."

`checkRequest` works out which of the two scopes was asked for:

| The app's `scope` | Read as |
| --- | --- |
| `snippets`, alone or beside others | `snippets` |
| `snippets:read snippets` | `snippets`, since it includes the other |
| `snippets:read`, alone or beside ones Snippr doesn't have | `snippets:read` |
| Left out, or empty | `snippets`, as it was when that was the only one |
| Only ones Snippr doesn't have, like `openid` | Refused: back to the app with `invalid_scope` |

`answerRequest` then stores *the smaller of the two*: what was asked for, or what you chose, whichever gives less.

| Asked for | Saving ticked | Stored |
| --- | --- | --- |
| `snippets` | Yes | `snippets` |
| `snippets` | No | `snippets:read` |
| `snippets:read` | No checkbox | `snippets:read`, even if a form written by hand says yes |

**A missing checkbox means no.** A browser sends nothing at all for an unticked checkbox, not a "no". So the server can't tell "unticked" from "this form never had the field". It reads both as no saving, which is the safe way to be wrong. The page has no code of its own for the checkbox, so it works the same before JavaScript has loaded.

**Enter on the checkbox does nothing.** Space is the key that ticks a checkbox. Enter in one sends the form, as if you had pressed the form's first submit button. Browsers call that the form's *default button*. Here it was Deny, so pressing Enter on "Let it save new snippets" told the app no, and you had to start again from the app. Putting Allow first would be worse, since Enter would then give access.

So `ConsentForm` puts a hidden button before the others: `<button type="submit" formMethod="dialog" hidden />`. `formMethod="dialog"` means "close the dialog this form is in". This form isn't in one, so the browser does nothing. Two other ways were weighed:

- **A hidden button that's `disabled`.** The HTML standard says Enter does nothing when the default button is disabled, and Safari's engine and Firefox follow it. Chrome skips the disabled button and presses the next one, which is Deny.
- **Ignoring the key in JavaScript.** It works, but only once the page's JavaScript has loaded, and the rest of this form doesn't need any.

The token form on the Connect page does use JavaScript for this ("What a token or connection may do", in "MCP server"). `e2e/oauth.spec.ts` presses Enter here with JavaScript on and off.

The app finds out when it trades the code: the answer's `scope` says what it was given. OAuth requires that when it's less than was asked for (RFC 6749, section 3.3). What the scope changes after that is under "What a token or connection may do", in "MCP server".

**Pressing a button checks everything again.** Allow and Deny are Server Actions (`src/app/actions/answer-oauth-request.ts`). Next.js refuses one that didn't come from our own pages, so another site can't press Allow for you. But the form carries the request back as plain text, which the person sending it can change. So `answerRequest` trusts nothing from the first check and runs it again. If something no longer passes, it sends you back to the page, which explains.

**Saving stays unticked when Allow has to be tried again.** Three things can stop an Allow and send you back to the page: Snippr can't look the app up just then, you've been signed out, or another app took the last of the 20 places. The page starts with "Let it save new snippets" ticked. So without help, someone who had unticked it would have to notice and untick it again, or give more access than they meant to.

The help is a note in the address. When the box was unticked, `answerRequest` sends you back with one more parameter after the app's own:

```text
/oauth/authorize?client_id=...&state=xyz&snippr_save=no
```

`readConsentParams` splits that address into the app's request, without the note, and whether the box starts ticked. The whole address, note included, is what "Try again" links to and what `/login` brings you back to, so the choice survives both. Three rules keep the note from doing anything else:

- **It can only untick the box.** Anyone can write an address, and an app writes the one that brings you here. `no` is the only value that counts, and it gives less access. There's no value for "ticked", because that's how the page starts anyway.
- **The app never gets it.** The answer to an app is built from its return address and its `state`, not from the page's address.
- **It isn't kept in the form.** The form holds only the app's request, so the box you see is what counts. Tick it again on the second try, and if that Allow has to be repeated too, it comes back ticked.

A cookie or a database row could have held the choice instead. Either would need a way to tell which request it belonged to, and a time to be cleaned up. The address already belongs to one request and goes away with it. Deny doesn't carry the choice, since someone pressing it isn't giving any access.

**What Allow does.** It makes a code from 32 random bytes and stores the code's hash with the PKCE challenge, the return address, and the resource. Then it sends you back to the app:

```text
http://localhost:3118/callback?code=...&state=xyz&iss=https://snippr.dev
```

The code lasts 60 seconds. `state` is the app's own value, returned untouched so the app can match the answer to its question. `iss` (issuer) names the server that answered, so an app connected to several can tell that the code came from the one it asked. Deny sends `error=access_denied` in place of the code and stores nothing.

**The limit holds under a lock.** Allow counts your connections and adds the new one inside `withConnectLock`, which makes your other presses of Allow wait. `oauth-store.db.test.ts` sends 10 at once against a limit of 3 and checks that 3 get in. The store has no other way to add a connection.

**Coming back after signing in.** The consent page sends you to `/login?returnTo=/oauth/authorize?...`. Anyone can write a link to the login page, so `returnPath` (`src/lib/return-path.ts`) accepts that one path and sends everything else to the dashboard. Without it, `/login?returnTo=https://evil.example` would be an *open redirect*: a link that starts with snippr.dev and ends up somewhere else. If GitHub or Google refuses the sign-in, NextAuth comes back to `/login` without `returnTo`, so a second try leads to the dashboard and you start again from the app.

**Snippr's own address comes from `NEXTAUTH_URL`** (`src/lib/oauth-server.ts`), never from the request. A request says which host it's for in its `Host` header, and a client can write anything there. It must be HTTPS, as the MCP spec says every authorization server address must be. Plain HTTP is accepted only on `localhost` or `127.0.0.1`, where `npm run dev` and the end-to-end build run, and anything else throws.

#### Trading a code for tokens

The app now has a code in its hands and 60 seconds to use it. It calls the *token endpoint*, `POST /api/oauth/token`, from its own side, not through your browser. Split over lines, and without the encoding:

```text
grant_type=authorization_code
&code=...
&code_verifier=dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk
&client_id=https://claude.ai/oauth/claude-code-client-metadata
&redirect_uri=http://localhost:3118/callback
&resource=https://snippr.dev/api/mcp
```

and gets back:

```json
{
  "access_token": "snippr-access_...",
  "token_type": "Bearer",
  "expires_in": 3600,
  "refresh_token": "snippr-refresh_...",
  "scope": "snippets"
}
```

The body is a form, not JSON, because OAuth says so. `expires_in` is in seconds: one hour. Before the hour is up, the app sends `grant_type=refresh_token` with its refresh token and gets an answer of the same shape, with both tokens new. The old refresh token is used up. The 30 days start again with each new one, so an app in use stays connected, and one left alone for a month has to ask you again.

**Nobody is signed in here.** Every other route that touches your library starts from a session or a Bearer token. This one can't, because getting a token is what it's for. The proof is in the body: the code with its verifier, or the refresh token. The user comes from the row that matches, never from the request.

**The verifier proves it's the same app.** This is the second half of PKCE. The app sent `code_challenge` to the consent page, which is the SHA-256 of `code_verifier`. Now it shows the verifier, and `verifierMatches` hashes it and compares. The two values in these examples are a real pair, from appendix B of RFC 7636, the standard that defines PKCE. The unit test uses them, so the check is held to the standard and not only to itself.

**The order of the checks is deliberate** ([0096](./adr/0096-disconnect-on-a-second-use-only-when-the-rest-checks-out.md)). `handleTokenRequest` in `src/lib/oauth-tokens.ts` goes through them like this, and the first failure stops the rest:

1. **The form.** The right content type, nothing sent twice, nothing required missing. Otherwise `invalid_request`. A `grant_type` other than the two above gets `unsupported_grant_type`.
2. **The match.** The code or refresh token exists, and belongs to this app, with the right return address and verifier. Otherwise `invalid_grant`. A wrong `resource` gets `invalid_target`.
3. **Used before?** Then the app is disconnected, which deletes every token it has, and the answer is `invalid_grant`. This comes after the match so that someone who finds an old code in a browser history, without its verifier, can't disconnect your app with it.
4. **Expired?** Also `invalid_grant`, but nothing is deleted.
5. **The trade.** The store uses the code up and saves the new pair in one transaction. If it says another request got there first, that's a second use too, and step 3 applies.

An app may leave out `redirect_uri` and `resource`, and on a refresh `client_id`, but can't get them wrong. 0096 has the reason for each.

**Errors are in OAuth's shape, not Snippr's.** For example, `{ "error": "invalid_grant", "error_description": "..." }`. The app reads `error` and decides what to do: `invalid_grant` means "ask the user to Allow again". So this route isn't wrapped in `withErrors`, and answers `server_error` by itself if something throws. Every answer has `Cache-Control: no-store`, so that nothing between Snippr and the app keeps a copy of a token.

**A disconnect is logged** as "Disconnected an OAuth app:" with the app's id and the connection's, never a code or token.

`oauth-tokens.test.ts` tests each rule against a fake store. `oauth-tokens.db.test.ts` runs the same function on Postgres, for what a fake can't show: after a second use no token is left, another app of the same user still works, and 5 trades of one code at once give out one pair and leave none working.

#### Connected apps and Disconnect

The Connect page lists your connected apps under your tokens. Each row has the app's name, as its own document gave it when you pressed Allow, a line of dates, and a line saying what the app may do:

```text
Claude Code
Connected Dec 1, 2026 · Last used Dec 9, 2026      [Disconnect]
Can search, read, and save
```

"Never used" takes the place of the last use until the app makes its first MCP request. The last line is "Can search and read, not save" for an app connected without saving ("What a token or connection may do", below). The list comes from `oauthStore.list`, so it shows only connections that hold a refresh token that still works. One that never finished connecting, or went 30 days unused, can't work again, so it isn't shown. Guests see neither list, since they can't make tokens or press Allow.

**The same app can appear twice.** Every press of Allow is its own connection ([0094](./adr/0094-one-oauth-connection-per-allow.md)), so Claude Code on a laptop and on a desktop are two rows called "Claude Code". Their dates tell them apart. A screen reader gets the dates too: each Disconnect button names the row's dates and what the app may do as its *description* (`aria-describedby`), which a screen reader reads after the button's name. For example, "Disconnect Claude Code, button, Connected Dec 1, 2026 · Never used Can search and read, not save". A token's Revoke is described the same way, since tokens and apps share one row component. A token's row has one more line, for when it stops ("When a personal token stops", under "MCP server").

**Disconnect works like Revoke.** It takes two presses (`useConfirmPress`), and focus moves to the next row's button, or to the "Connected apps" heading once the list is empty (`useKeepFocus`). Tokens and apps share one list component in `ConnectClient.tsx`, `RemovableList`. The two differ only in their words and the route they call. The second press sends `DELETE /api/connections` with the connection's id. `disconnectApp` (`src/lib/oauth-connections.ts`) checks the session, then asks the store to delete the connection by its id *and* your user id together. So someone else's connection and one that's already gone both get the same `403`, and nobody can learn which ids exist. Deleting the row deletes its code and tokens with it (`onDelete: Cascade`), so the app's next MCP request gets a `401`, and so does its next refresh. To get back in, it has to send you to the consent page again.

Like `/api/tokens`, the route only accepts a browser session. An app can't disconnect itself or another app with its token. There's no `GET`: the page reads the list from the store as it renders.

The consent page says you can disconnect the app on the Connect page, with a link that opens in a new tab so the request on the consent page isn't lost.

`oauth-connections.test.ts` checks the `401`, the `400`s, and the `403`s against a fake store. `e2e/connect.spec.ts` seeds two connected apps, disconnects both from the keyboard, checks where focus lands each time, and checks that each app's access token is refused at `/api/mcp` once its row is gone, while the other's still works.

#### Checked against the spec

Snippr runs its own authorization server, so a mistake in it could hand someone access to another person's library ([0093](./adr/0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md), decision 1). The answer 0093 gave was a test for every rule it relies on. Before 1.9's release, every server-side MUST was read from the sources below and matched to a test. A *MUST* is the word standards use for a rule that isn't optional. *SHOULD* is a strong recommendation that can be skipped for a stated reason.

The sources, read on 2026-12-10:

- **The MCP authorization spec, version 2026-07-28** ([modelcontextprotocol.io](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)), with the four pages it makes binding: Security Considerations, Authorization Server Discovery, Client Registration, and its section on Client ID Metadata Documents. Below, "Spec" means the main page, and the others go by their names.
- **The MCP security best practices** ([modelcontextprotocol.io](https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices)), which the spec links to for consent pages. Below, "Security best practices".
- **Anthropic's connector docs**, [Authentication](https://claude.com/docs/connectors/building/authentication) and [Troubleshooting](https://claude.com/docs/connectors/building/troubleshooting). These describe what claude.ai and Claude Code actually do, which is sometimes stricter than the spec. Below they're "Anthropic".
- **The client document draft**, [draft-ietf-oauth-client-id-metadata-document-03](https://datatracker.ietf.org/doc/draft-ietf-oauth-client-id-metadata-document/) (2 November 2026), the newest version. The MCP spec says a server MUST consider its security considerations, which are section 10. Below it's "Draft" with a section number. It was added to the review before the 1.9 release, as the roadmap asked.

Two more were read on 2026-12-23, for the rules about scopes, along with those parts of the spec and the best practices again:

- **OAuth 2.0 itself**, [RFC 6749](https://www.rfc-editor.org/rfc/rfc6749). Section 3.3 says what a scope is and what the server owes the app about it, and section 6 covers refreshing.
- **Bearer tokens**, [RFC 6750](https://www.rfc-editor.org/rfc/rfc6750), the standard behind `Authorization: Bearer ...` and the `WWW-Authenticate` answers to it. Section 3.1 defines `insufficient_scope`.

The review found three rules with nothing holding them, and each now has a test. Every authorization server address must be HTTPS. That was true only because production's `NEXTAUTH_URL` is, so `oauthServer` now refuses anything else outside localhost. The consent page must show where it sends you, and that logic moved from the page into `returnHost`, where a test can reach it. And the MCP server must never pass a client's token on, which `mcp.test.ts` now checks against the one outside call a tool makes: Claude's.

Reading the client document draft before the release found nothing unguarded, but three of its rules had no test of their own: that fetching a document caches nothing and sends nothing about the user, that Snippr's own address can't be a client id, and that a document that can't be read or is wrong never leads to a redirect. Each has one now. It also found two SHOULDs Snippr doesn't follow, listed below with why.

1.10 gave Snippr a second scope, so the rules about scopes started to apply ([0099](./adr/0099-close-1-9-2-and-scope-1-10-to-a-read-only-connection.md)). Until then this section listed them as not applicable. Reading them found nothing broken, but three had no test that checked them directly, and each has one now: that `snippets` can do everything `snippets:read` can, that a refresh asking for less than the connection holds is told what it really got, and that the consent page says what the app is asking for.

| Rule (a MUST unless it says otherwise) | Source | Tests |
| --- | --- | --- |
| **Discovery** | | |
| `/api/mcp` publishes protected resource metadata (RFC 9728) | Spec, "Overview"; Discovery | `oauth-metadata.test.ts`: "names /api/mcp and the server that hands out its tokens", "lives where RFC 9728 puts it for a resource with a path"; `e2e/oauth.spec.ts`: "an app finds OAuth, connects, refreshes, and is disconnected" |
| It lists at least one authorization server, and the first is the one Claude uses | Discovery; Anthropic | "names /api/mcp and the server that hands out its tokens" |
| Its `resource` equals the connector address exactly | Anthropic | the same, and `e2e/oauth.spec.ts`'s `discover` |
| A request without a working token gets `401` with `resource_metadata` in `WWW-Authenticate`. Anthropic needs the `401`: a header on a `200` is ignored | Discovery; Anthropic | `mcp.test.ts`: "is 401 pointing at the resource metadata without a token" |
| The authorization server publishes its metadata (RFC 8414) | Spec, "Overview" | `oauth-metadata.test.ts`: "lists the endpoints and what they support", "finds the token endpoint from /api/mcp's address alone" |
| The metadata's `issuer` is the address clients built its URL from | Discovery | "names the issuer the resource metadata points to", and the two SDK discovery tests |
| `code_challenge_methods_supported` lists `S256`, or clients stop | Security Considerations; Anthropic | "lists the endpoints and what they support" |
| A server that sends `iss` advertises `authorization_response_iss_parameter_supported` | Spec, "Authorization Response Validation" | "lists the endpoints and what they support" |
| Claude picks a client document only if the metadata has both `client_id_metadata_document_supported` and `none` | Anthropic | "lists the endpoints and what they support" |
| **Which apps may ask** | | |
| A client id is HTTPS, has a path other than `/`, and has no username, password, fragment, or `.` or `..` in its path | Draft, 3 | `oauth-clients.test.ts`: "refuses %s" under "the client id, checked before anything is fetched" |
| Client ids are compared as plain strings, never tidied first | Draft, 3 | "refuses %s" (capitals in the host, the usual port spelled out, a space in front) |
| A client id that equals Snippr's own address is refused (a SHOULD) | Draft, 10.1 | "refuses a host that isn't on the list: %s" (Snippr itself) |
| The fetched document's `client_id` equals its address exactly | Client Registration; Draft, 4 | "refuses %s" (another app's client_id) |
| The document is JSON with its required fields | Client Registration | "refuses text that isn't JSON", "refuses %s" |
| Only a `200` counts as a document, and redirects aren't followed | Draft, 4 and 6 | "refuses a %i", "doesn't follow a redirect, even to a good document" |
| An app whose `grant_types` or `response_types` share nothing with Snippr's is refused. Snippr asks for more: a code, and no client secret. It also hands every app a refresh token, and an app whose document doesn't list `refresh_token` can leave it unused | Draft, 6 | "refuses %s" (a client that doesn't use codes, one that wants a token in the redirect, one that signs in with a key) |
| Fetching documents considers server-side request forgery | Security Considerations | "refuses a host that isn't on the list: %s", "doesn't follow a redirect, even to a good document", "gives up on a server that never answers", "reads a document exactly at the size limit, and refuses one byte more" |
| Nothing is fetched from a *special-use* address, such as this machine, a private network, or a cloud metadata service. The draft asks for a check of the address a name looks up to. Snippr meets it a different way: it fetches only hosts on its list, and every other name, number, or IPv6 address is refused before any lookup. 0093 chose the list partly to avoid that lookup check, which is easy to get wrong on serverless. What's left is trust in `claude.ai`'s own DNS | Draft, 10.7 | "refuses a host that isn't on the list: %s" (this machine, by name, by number, and over IPv6; a private network; a cloud metadata service) |
| The test build's loopback exception is off in production | Draft, 10.7 | "refuses it when the host isn't named, as in production", and `testClientHost`'s tests, which throw unless Snippr itself runs on localhost |
| Failed fetches and bad documents aren't cached | Draft, 6.2 | "asks for JSON, sends nothing about the user, and keeps no copy". Snippr caches no document at all |
| **Where the answer goes** | | |
| The return address matches one in the app's document exactly, except a loopback address's port, which RFC 8252 and Anthropic say to ignore | Client Registration; Security Considerations, "Open Redirection"; Anthropic | "refuses an https one that differs by %s", "refuses a localhost one with %s", "accepts %s for a program on this computer" |
| A return address is HTTPS or on this computer | Security Considerations, "Communication Security" | "refuses %s even when the document lists it" |
| claude.ai's `https://claude.ai/api/mcp/auth_callback` and Claude Code's loopback address on any port, as `localhost` or `127.0.0.1`, both work | Anthropic | "accepts Claude Code's real document, on whatever port it picked", "accepts one with only the three required fields" |
| Nobody is redirected to an address that isn't trusted, including when the client document can't be read or is wrong | Security Considerations, "Open Redirection"; Draft, 6.1 | `oauth-authorize.test.ts`: "refuses %s without a redirect" (an unknown client, a return address that isn't the app's, a document that can't be read, a document for another app), "never goes to a return address that isn't the app's"; `e2e/oauth.spec.ts`: "an app Snippr doesn't know gets an error page" |
| The consent page clearly shows the return address's host | Security Considerations, "Localhost Redirect URI Risks" | `oauth-authorize.test.ts`: "names the host for %s", "says this computer, in words, for %s"; `e2e/oauth.spec.ts`'s `connect` |
| **Codes and tokens** | | |
| Every authorization server address is HTTPS | Security Considerations, "Communication Security" | `oauth-server.test.ts`: "refuses %s, which isn't https or this computer" |
| PKCE with S256, checked against the verifier | OAuth 2.1, via Spec; Anthropic | `oauth-authorize.test.ts`: "tells the app about %s" (no challenge, plain); `oauth-tokens.test.ts`: "accepts RFC 7636's example, and nothing else" |
| A code works once and runs out | OAuth 2.1, via Spec | `oauth-store.db.test.ts`: "refuses a used code, and still finds it so the reuse shows", "refuses a code at the moment it expires" |
| Refresh tokens are rotated for public clients, and the new one comes in the same answer that ends the old | Security Considerations, "Token Theft"; Anthropic | `oauth-tokens.test.ts`: "answers with a new pair and stores only their hashes"; `e2e/oauth.spec.ts`: "an app finds OAuth, connects, refreshes, and is disconnected", "a refresh token used twice disconnects the app" |
| A refresh token that no longer works gets `invalid_grant` | Anthropic | `oauth-tokens.test.ts`: "refuses a made-up one, and another app's"; `e2e/oauth.spec.ts` |
| The token endpoint takes `application/x-www-form-urlencoded` | Anthropic | "refuses anything but a form", "reads the content type in any case, with or without a charset" |
| Tokens are stored safely | Security Considerations, "Token Theft" | "answers with a new pair and stores only their hashes"; `oauth-authorize.test.ts`: "stores a code as its hash and sends the code to the app" |
| A past Allow that gets reused is tied to the app and the resource. Snippr never reuses one: every request shows the consent page, and each Allow is a new connection (0094). What lasts is the refresh token, and it only works for its own app and resource | Draft, 10.12 | `oauth-tokens.test.ts`: "refuses a made-up one, and another app's", "goes by the stored resource when none is sent, and refuses another" |
| **Scopes** (what each one allows is under "What a token or connection may do") | | |
| An app that names no scope gets a fixed default or an `invalid_scope` error. Snippr's default is `snippets`, and the choice about saving is still yours | RFC 6749, 3.3 | `oauth-authorize.test.ts`: "accepts %s, and says which was asked for" (no scope, an empty scope), "asked for %s with saving %s, stores %s" |
| Scopes are case-sensitive, and their order doesn't matter | RFC 6749, 3.3 | "tells the app about %s" (a scope in capitals), "accepts %s, and says which was asked for" (both, in either order) |
| When the scope given isn't the one asked for, the answer names the one given. Snippr's answer always names it | RFC 6749, 3.3 and 5.1 | `oauth-tokens.test.ts`: "says snippets:read for a read-only connection, asked for %s", "says snippets for a connection that may save, asked for snippets:read"; `e2e/oauth.spec.ts`: "an app connected without saving can only search and read" |
| A refresh can't get a scope you didn't give, and the new refresh token has the same scope as the old one | RFC 6749, 6 | `oauth-tokens.db.test.ts`: "keeps a read-only app read-only, however often it refreshes"; `oauth-tokens.test.ts`: "says snippets:read for a read-only connection, asked for %s" |
| A broader scope counts as the narrower ones in it. So `snippets` can search and read, and asking for both is asking for `snippets` | Spec, "Step-Up Authorization Flow" | `mcp.test.ts`: "lets %s search and read"; `oauth-authorize.test.ts`: "accepts %s, and says which was asked for" (both) |
| A request the token's scope doesn't cover gets a `403` | Spec, "Error Handling" | `mcp.test.ts`: "answers a save with a 403 that asks for snippets, and saves nothing", "refuses a save from the SDK's own client, signed in by %s", "refuses a whole batch with a save in it, from %s"; `e2e/oauth.spec.ts`: "an app connected without saving can only search and read" |
| That `403` has a `WWW-Authenticate` header, as the `401` does. What goes in it is a SHOULD: `error="insufficient_scope"`, the scope that was needed, and `resource_metadata` | RFC 6750, 3; Spec, "Runtime Insufficient Scope Errors" | "answers a save with a 403 that asks for snippets, and saves nothing". This is for OAuth access tokens. A personal token isn't one, and its `403` leaves the header out on purpose ("What a token or connection may do", below) |
| **`/api/mcp`** | | |
| Access tokens are checked: an unknown or expired one is refused | Spec, "Token Handling" | `api-tokens.test.ts`: "refuses one that isn't stored, like after a disconnect", "refuses one at the moment it expires" |
| A token must have been issued for `/api/mcp` (the audience check) | Spec, "Token Handling"; Security Considerations | "refuses one issued for another address" |
| An invalid or expired token gets `401` | Spec, "Token Handling" | `mcp.test.ts`: "is 401 for an app's expired token, so the app refreshes", "is 401 for a token that doesn't exist, and says to make one" |
| No other kind of token is accepted | Spec, "Token Handling" | `api-tokens.test.ts`: "refuses a refresh token, without looking it up", "doesn't look up something that isn't a Snippr token" |
| A client's token is never passed on | Security Considerations, "Access Token Privilege Restriction" | `mcp.test.ts`: "never hands %s on, even to Claude" |
| **The consent page** (the spec's rules here bind *proxy* servers, which pass sign-in on to another company's server; Snippr isn't one, but 0093 follows them) | | |
| The page names the app and shows what it's asking for. The rule says to show the scopes. Snippr shows what they mean, since "snippets:read" says little to most people | Security best practices, "Consent UI Requirements" | `e2e/oauth.spec.ts`'s `connect`, and "an app that asks only to read gets no checkbox" |
| The page can't be shown in another site's frame | Security best practices, "Consent UI Requirements" | `security-headers.test.ts`: "refuses to be framed by any site" |
| Allow can't be pressed from another site | Security best practices | Next.js checks a Server Action came from our own pages. That's Next's code, not tested here |

**Not tested here, and why.** Three of Anthropic's requirements are about the deployment, not the code. Claude gives discovery and the token endpoint 10 seconds to answer, and a refresh 30. Snippr's token endpoint makes a few indexed queries, but only real traffic shows real times. Requests come from `160.79.104.0/21`, so nothing in front of Vercel may block that range. And snippr.dev needs an IPv4 address, since connectors don't use IPv6 alone. All three are covered by Ryan's check on the roadmap: connecting claude.ai and Claude Code to snippr.dev.

**Not applicable.** Rules for OpenID Connect discovery apply to servers that publish that instead of RFC 8414. Rules for Dynamic Client Registration apply to servers with a registration endpoint, and Snippr has none. The proxy rules about storing consent in cookies and `state` values apply to a server that sends you on to another company's sign-in. Rules that bind the client, like sending `resource` or checking `iss`, are the app's to follow. The draft's rules for logos (10.9) bind a server that shows an app's `logo_uri`, and Snippr shows none. Its rules for CIMD services (10.13) bind a server that hands out client ids for other apps, and Snippr doesn't.

**SHOULDs Snippr doesn't follow:**

- **Accepting capitals in `resource`'s scheme and host** (Spec, "Canonical Server URI"). Snippr compares `resource` letter for letter, so `HTTPS://snippr.dev/api/mcp` gets `invalid_target`. claude.ai and Claude Code send the lowercase form the spec calls canonical, so an exact match costs nothing in practice and is one less thing to get wrong.
- **Caching client documents by their HTTP cache headers** (Client Registration; Draft, 6.2 and 11.1). Snippr fetches the document each time the consent page asks, so a change to it counts straight away. The cost is one small request per visit to the consent page, by a person.
- **Fetching a connected app's document again later** (Draft, 6 and 6.1). The draft suggests re-reading it now and then, and dropping the app's refresh tokens if its `client_id` stops matching. Snippr reads it only on the consent page, so a connection lasts until it's disconnected, whatever the document says later. A refresh token rotates each time it's used, so a connection that's in use never runs out on its own. The risk is small while the only trusted host is `claude.ai`, and checking at the token endpoint would make a claude.ai outage break refreshes, which the draft also says to avoid. It's on the roadmap under Parked.
- **Naming the client id's host on the consent page** (Draft, 10.6). The page names the app and where it sends you, not where its document came from. With one trusted host, that's always `claude.ai`, so the line would say the same thing on every visit. It starts to matter with a second host, since a document there could use the same name as one on `claude.ai`. The comment on `TRUSTED_CLIENT_HOSTS` says to add the line before adding a host.

**Advice on scopes Snippr doesn't follow.** The best practices have a section called "Scope Minimization". For a server it's advice: its only SHOULD is for clients. Snippr goes a different way on two points:

- **Starting small and asking for more later.** The advice is to have the app ask for the least at first, then for more when it needs it, and to list only the basic scopes in `scopes_supported`. Snippr's `401` names `snippets`, the wider scope, and both documents list both. The point of the advice is that nobody hands over more than they meant to. Snippr meets it by asking you, on the consent page, before anything is given ([0099](./adr/0099-close-1-9-2-and-scope-1-10-to-a-read-only-connection.md), decision 2). Starting small wouldn't work with the rest of the design either. An app that can't save isn't offered the save tool (decision 3), so it would never try to save, and so never ask for more. The cost is that someone who presses Allow without reading gives the wider scope, which can add snippets but never change or delete one.
- **Logging when an app is given less than it asked for.** Snippr doesn't. The connection's row says what was given and when, and the Connect page shows it. What was asked for isn't kept anywhere.

The SHOULDs it does follow: `scope` in the `401` and the `403`, one `403` that names everything the request needed, no `offline_access` in `scopes_supported`, `iss` on error answers as well as codes, access tokens that last an hour, and a warning on the consent page for a program on this computer. From the draft: fetching the document to show the app's name (10.6), reading at most 5 kilobytes of it (10.11), asking for `application/json` (6, 10.7.1), fetching only HTTPS addresses (10.7), and sending no cookies or anything about the user with the fetch (11.1).

### Recently deleted

Deleting a snippet moves it to Recently deleted for 30 days ([0067](./adr/0067-recently-deleted-a-30-day-trash-emptied-when-the-library-loads.md)). It's a *soft delete*: the row stays, with the time of the delete in `deletedAt`. For example, a snippet deleted at noon on 1 November has `deletedAt = 2026-11-01 12:00`, shows "Gone in 30 days" on its card, and is purged (deleted for real, with SQL's `DELETE`) the first time its owner's dashboard loads after noon on 1 December.

What happens to a deleted snippet:

- **Deleting takes one press,** from the card, the preview, or the edit form (`useDeleteSnippet`). The toast says "Moved to Recently deleted." and offers Undo, which sends the same request as Restore, below. If Undo fails, for example because a snippet was added meanwhile and the library is full, the error is a toast too, because the card it came from is gone. Delete forever and Empty keep a two-step confirm, since neither can be undone ([0070](./adr/0070-one-press-delete-with-undo-and-an-empty-button.md)).
- **It's out of everything else.** Every query in `snippetStore` adds `deletedAt: null`, except the five about the trash and `findOwner`. `findOwner` only says who owns a row, for the ownership check, and the write after it does filter, so a deleted snippet still gets a `403`. So it isn't in the cap's count, AI search, folder counts, or MCP's `get_snippet`, and `PATCH` can't edit, move, or archive it. Only the dashboard page loads it, for the Recently deleted view.
- **Restoring** (`PATCH` with `{ id, deleted: false }`) clears `deletedAt`. Deleting doesn't touch `archivedAt` or `folderId`, so the snippet goes back where it was: the archive, its folder, or Unorganized if its folder was deleted meanwhile. It's refused while the library is full, and for a snippet deleted over 30 days ago, even if it hasn't been purged yet. A restore comes on its own: a `PATCH` that also changes a field gets a `400` ("Restore a snippet on its own, then change it."), since a deleted snippet can't be edited.
- **Delete forever** (`DELETE` with `{ id, forever: true }`) purges it, but only if it's already in Recently deleted. A plain `DELETE` on a snippet that's already there is "not found", so its 30 days don't restart.
- **Empty** (`DELETE /api/trash`, no body) purges everything the user has in Recently deleted, whatever its dates, and answers `{ deleted: n }` ([0070](./adr/0070-one-press-delete-with-undo-and-an-empty-button.md)). Its query is `snippetStore.emptyTrash(userId)`: one `DELETE` where `userId` matches and `deletedAt` is set, so nothing outside Recently deleted, and nobody else's, can match. `library-store.db.test.ts` gives two users deleted, archived, and active snippets, empties one user's trash, and checks that only those rows went. The button sits beside the Recently deleted heading (`EmptyTrashButton`) and takes two presses, like Delete forever, since neither can be undone. An empty trash answers `{ deleted: 0 }`, not an error.
- **The trash has a limit**: as many as the library, so 50 for members and 10 for guests (`trashLimit` in `src/lib/trash.ts`). The delete that goes over it also purges the oldest deleted snippets, in the same transaction. With the cap, that keeps an account to twice its cap in rows.

**Emptying the trash** has no scheduled job. The dashboard page calls `snippetStore.purgeExpiredTrash(userId, cutoff)` before reading anything. The cutoff is 30 days before now (`trashCutoff`). It's the only delete in Snippr that nobody clicks, so it's scoped twice: `userId` in the `WHERE`, and a `deletedAt` that has to be set and older than the cutoff. `library-store.db.test.ts` gives two users an expired, a borderline, a recent, an archived, and an active snippet each, purges one user, and checks that exactly one row went. Someone who never comes back keeps their expired rows. Nobody can see them, and deleting the account removes them.

**A dashboard with nothing in it says where the snippets went.** `emptyState` (`src/lib/empty-state.ts`) picks the words when there are no cards to show. With nothing in the library, it looks at the archive and Recently deleted before calling it empty:

| In the archive | In Recently deleted | The dashboard says |
| --- | --- | --- |
| Nothing | Nothing | "Your library is empty." |
| Something | Nothing | "Everything's archived." |
| Nothing | Something | "Everything's deleted." |
| Something | Something | "Everything's archived or deleted." |

The line below it names the sidebar row to open, and only a row that's there, since Archive and Recently deleted hide at zero. The two that mention deleted snippets also say they're kept for 30 days, from `TRASH_DAYS`, because those are the ones with a deadline. A demo guest doesn't get that sentence: the whole demo is deleted after 24 hours, and the banner on the same page says so. All four offer a New snippet button while there's room. On a phone the line says "Open Folders" instead of naming the sidebar (next). Until 1.9.2 only the archive was checked. So deleting your last snippet said "Your library is empty. Start with the code you keep rewriting.", as if you'd never saved anything.

**Words that depend on the screen.** Some of those lines are only true on some screens. Below 768px there's no sidebar beside the cards, only a button called Folders. And a card can't be dragged by touch, or in a narrow window, where the folders are behind that button and there's nowhere to drop it. So a line that names either one comes in two versions:

| Where | With room for the sidebar | Without |
| --- | --- | --- |
| Everything's archived | "Open Archive in the sidebar to bring a snippet back." | "Open Folders, then Archive, to bring a snippet back." |
| The toast after archiving | "Archived. It's under Archive in the sidebar." | "Archived. It's under Archive in Folders." |

| Where | Where a card can be dragged | Where it can't |
| --- | --- | --- |
| An empty folder | "Drag a snippet here, or make one while the folder is open." | "Press Move on a snippet's card to put it here, or make one while the folder is open." |
| Things to try, first line | "Drag a card onto a folder in the sidebar." | "Move a snippet to a folder: press Move on its card and pick one." |

They're two questions, not one. A large tablet has the sidebar but can't drag, so it reads "Open Archive in the sidebar" and "Press Move on a snippet's card".

`ScreenWords` (`src/components/ScreenWords.tsx`) shows the right one. It puts both in the page and hides one with CSS, using a *media query*: a condition about the screen, like "at least 768px wide". Tailwind writes them as prefixes, so `max-md:hidden` hides something below 768px and `pointer-coarse:hidden` hides it when the main pointer is a finger. The other way was to ask in JavaScript and draw only one. But the server doesn't know how wide the screen is, so a phone would see the wrong words first and then watch them change. The hidden one is `display: none`, which a screen reader skips too. `emptyState` stays a plain function that knows nothing about screens: it returns the usual `hint`, and `swap` with what the hint needs (`sidebar` or `drag`) and what to say otherwise.

The toast does ask in JavaScript (`window.matchMedia` in `useArchiveSnippet`). It's made by a click, long after the first frame, and a toast's message is a plain string. `SIDEBAR_FITS` in `src/lib/sidebar.ts` holds the width it asks about, and the dashboard uses the same one to close the drawer when a window grows. One wording for every screen, like "It's under Archive", was also possible, but on a phone it wouldn't say where Archive is.

The countdown on each card ("Gone in 12 days", `goneIn`) is worked out from a time the page passes to `DashboardClient` as `now`. If each render read its own clock, the server's HTML and the browser's first render could disagree around a day boundary, and React would complain that the markup didn't match (see "hydrates" above). A demo guest's cards have no countdown, for the same reason the empty dashboard doesn't give them 30 days: `goneIn` takes `isGuest` and returns `null`. Until 1.9.2 a guest read "Gone in 30 days" under a banner that said 24 hours. Counting down to the end of the demo instead was the other choice. But the banner already gives that deadline, and every card would repeat it.

## Authentication

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Snippr (NextAuth)
    participant P as GitHub or Google
    participant DB as Postgres

    B->>S: click "Continue with GitHub"
    S-->>B: redirect to provider
    B->>P: approve access
    P-->>B: redirect to /api/auth/callback/github
    B->>S: callback with code
    S->>P: exchange code for profile + email
    S->>DB: is this provider account already attached?
    alt first time this account signs in
        S->>P: is the email verified? (Google claim or GitHub /user/emails)
        P-->>S: verified or not
        S-->>B: if not verified, redirect to /login?error=AccessDenied
    end
    S->>DB: find Account, or link to User with same email, or create User
    S->>DB: create Session row holding the token's SHA-256
    S-->>B: set session cookie, redirect to /dashboard
```

The cookie only holds a random session token. All user data stays in the database.

The `Session` table stores that token's SHA-256, never the token ([0061](./adr/0061-store-session-tokens-as-their-sha-256.md)). A *hash* is a one-way scramble: the same token always gives the same 64 hex characters, and the characters can't be turned back into the token. So on each request NextAuth's lookup hashes the cookie's token and finds the row with that hash. Someone holding a leaked copy of the table has only hashes, and a hash in a cookie matches nothing. This happens in an adapter wrapper, `withHashedSessionTokens` (`src/lib/session-tokens.ts`), around the four adapter methods that carry a token: create, look up, extend, delete. It wraps the Prisma adapter directly, inside the other wrappers, so they and NextAuth only see the cookie's token. It also hands the raw token back from `createSession`, because NextAuth sets the cookie from what that returns. The hash is plain SHA-256, the same as MCP tokens. A keyed or slow hash protects guessable values, and a session token is a random UUID or 32 random bytes, so there's nothing to guess.

Accounts with the same email are linked into one user ([0004](./adr/0004-nextauth-database-sessions-and-account-linking.md)), with emails stored and matched in lowercase so casing differences between providers don't split an account ([0010](./adr/0010-store-emails-lowercased.md)). To make that safe, a provider account being attached for the first time must come with an email the provider has verified ([0009](./adr/0009-require-verified-email-for-new-accounts.md)). GitHub's and Google's tokens are used during the sign-in and never stored ([0039](./adr/0039-stop-storing-provider-tokens.md)). Failed sign-ins return to `/login` with an error code that the page turns into a readable message.

### Demo guests

"Try the demo" on the landing page skips OAuth entirely ([0012](./adr/0012-demo-mode-as-expiring-guest-users.md)):

1. The form posts to a Server Action, `startDemoAction` (`src/app/actions/start-demo.ts`). Next.js rejects it unless it came from our own pages.
2. It counts the start against the visitor's IP (5 an hour, stored as a hash) and deletes guests that have expired.
3. In one transaction it creates a `User` with `guestExpiresAt` 24 hours out, a few seeded folders and snippets, and a `Session` row. The row holds the token's SHA-256 (`hashSessionToken`), the same as a NextAuth sign-in, or NextAuth would never find it.
4. It sets the same session cookie NextAuth would, holding the raw token, and redirects to `/dashboard`. From there the guest is an ordinary signed-in user.

An adapter wrapper (`src/lib/guest.ts`) enforces the rest. Once `guestExpiresAt` has passed, the guest's session counts as no session, even though NextAuth will have pushed the session row's own expiry out. Guests also can't have a GitHub or Google account attached; the dashboard's "Sign in to keep your own" signs the guest out first. The session carries `isGuest`, which the dashboard uses for its banner and checklist, and the AI handlers use to pick the guest limit.

A guest's dashboard also shows "Things to try" under the banner ([0049](./adr/0049-a-things-to-try-checklist-for-demo-guests-kept-in-a-cookie.md)). It lists four things a quick look would miss: dragging a snippet into a folder, AI search, a description written by Claude, and the Connect page. Each line ticks itself when the guest does it. For example, a drop into a folder ticks the first line, and pressing Enter in AI search ticks the second, even if the demo's AI is used up for the day. What's ticked, and whether the list is closed, live in one `snippr-try` cookie, such as `drag.search.closed`:

- **The server reads it** (`src/app/dashboard/page.tsx`, for guests only), so a ticked line or a closed list is right in the first frame.
- **The browser writes it.** `markTried` in `src/components/ThingsToTry.tsx` reads the cookie, adds the line, writes it back, and tells the list to redraw. The parts of the dashboard reach it through `TryProvider`, a React context the page wraps around everything for a guest only, so a member's actions never write the cookie.
- **A new demo starts it fresh.** `startDemoAction` deletes it, and it expires after 24 hours, like the guest.

On a touch screen or in a narrow window, the first line says to move a snippet with the card's Move button instead, since a card can't be dragged to a folder there ("Words that depend on the screen", under "Recently deleted").

## AI features

Both features call Claude synchronously from a Route Handler. The API key never reaches the browser.

All Claude calls go through `src/lib/ai.ts` ([0023](./adr/0023-one-ai-module-on-claude-haiku.md)): one client, Claude Haiku 5.5 for both features, thinking off, a 15-second timeout and one retry. A timeout or any error from the Anthropic API is a `502`. A missing `ANTHROPIC_API_KEY` is a `500`, since that's Snippr's setup and not Claude failing. The features take its `askClaude` function as an argument, so their tests use a fake Claude. The end-to-end tests run a production build, so they can't hand it a fake that way. Instead the build talks to a fake Anthropic API, `scripts/fake-claude.mjs`, through the real `ai.ts` and the real SDK ([0090](./adr/0090-close-1-7-1-and-scope-1-7-2-to-testing-what-isnt-tested.md)). How that works is in "End-to-end tests" in `docs/DEVELOPMENT.md`.

- **AI search** (`POST /api/snippets/search`): sends the query and a numbered list of every snippet's title, language, tags, and description. Archived and deleted snippets aren't read: the route passes `snippetStore.listActive`, which filters them out in the query ([0056](./adr/0056-archive-snippets-with-an-archivedat-column.md), [0067](./adr/0067-recently-deleted-a-30-day-trash-emptied-when-the-library-loads.md)). Claude replies with a JSON array of the matching numbers, and the handler maps those back to snippets. A reply that isn't one is logged and shown as no matches. The dashboard runs one search at a time and ignores a reply that arrives after a newer search or after AI mode is switched off (`src/lib/latest-only.ts`).
- **AI descriptions** (`POST /api/snippets/describe`): sends the code and language and asks for one sentence under 15 words. A snippet whose language is `prompt` gets its own wording. A saved prompt is written to be obeyed, so the rules go in the system prompt (a separate field Claude gives more weight than the text it's sent with), and the prompt goes between `<saved_prompt>` tags it can't close itself. A reply that isn't one finished line of at most 30 words is turned down with a `502`, and the form says so instead of filling in the description ([0044](./adr/0044-add-a-prompt-language-that-wraps-and-is-described-as-a-prompt.md), [0045](./adr/0045-put-the-saved-prompt-rules-in-the-system-prompt-and-check-the-reply.md)). The rules ask for the prompt's goal, not its steps, because a prompt with a list of steps used to get a step-by-step summary too long to pass ([0055](./adr/0055-ask-for-a-saved-prompts-goal-not-its-steps.md)).

Each user gets 30 calls an hour per feature, or 10 for demo guests. An empty query, empty code, or a search with nothing to search (no snippets, or only archived and deleted ones) is answered without Claude and isn't counted. The count is kept in the `AiUsage` table with one atomic statement per call; past the limit the handler returns `429` with a `Retry-After` header and Claude is never called. AI search only reads the library after that check, so a request past the limit costs one count instead of a read of every snippet. Oversized input gets a `400` first: 20,000 characters of code for descriptions, 1,000 for a search ([0011](./adr/0011-rate-limit-ai-endpoints-in-postgres.md), [0014](./adr/0014-validate-request-bodies-with-zod.md)). Describe also only accepts a language from the dropdown's list, since it goes into the prompt.

Demo guests also share a _ceiling_: one limit for the whole group, on top of each guest's own. All guests together get 500 calls a UTC day, searches and descriptions combined. If 499 calls have been made today, the next guest's call goes through and the one after gets a `429` with "The demo has used up its AI for today. It's back in about 7 hours, or sign in to keep going." Worst case it costs about $0.50 a day ([0046](./adr/0046-a-shared-daily-ceiling-on-demo-ai-calls.md)).

Inside that ceiling, guests from one IP address get at most 100 calls a day, so one person starting guest after guest can't use up the day for everyone. Their 101st call gets "Your network has used up its share of the demo's AI for today." The address is stored as an HMAC, like the demo-start limit's, and "network" is the word because everyone behind one router shares an address ([0047](./adr/0047-give-each-address-a-share-of-the-demo-ai-ceiling.md)). The 101st call also writes one line to the server log, "Demo AI: an address used its daily share", so Vercel's logs show whether real networks ever reach it. The calls after it aren't logged, so a script can't flood the log ([0048](./adr/0048-log-when-an-address-uses-its-share-before-changing-it.md)).

`checkAiLimits` in `src/lib/rate-limit.ts` runs the checks narrowest first: the caller's own hourly limit, then the address's share, then the ceiling. Each one stops a call before the wider counts go up, so a guest or an address past its own limit can't drain what everyone shares. Members skip both guest checks, and their address is never looked up. Both daily messages say how long until the reset, rounded to the hour (`backIn` in `src/lib/api-errors.ts`), because a clock time in UTC means little to most visitors.

Limits and trade-offs of the AI approach itself are in [0005](./adr/0005-ai-features-as-synchronous-claude-calls.md).

## Formatting code

The snippet form's Format button tidies the code in the box: indentation, spacing, one statement to a line. It runs entirely in the browser. The code isn't sent anywhere, and nothing is saved until you press Save ([0080](./adr/0080-a-format-button-with-prettier-and-sql-formatter-loaded-on-first-press.md)).

Two formatters do the work. Prettier handles TypeScript, JavaScript, JSON, CSS, and HTML. sql-formatter handles SQL, in its PostgreSQL dialect. Python, Rust, Go, and Bash get a greyed-out button and a line saying which languages it covers. A prompt gets no button, since it's prose.

**Nothing is downloaded until the first press.** Both formatters are big: TypeScript's first press fetches about 166 KB compressed, HTML's about 258 KB. So `src/lib/format-code.ts` never imports them at the top of the file. Each language has a loader that calls `import()` for just the pieces it needs. A *dynamic import* like `await import("prettier/plugins/postcss")` asks for a module while the code runs, and the bundler puts that module in a file of its own that the browser fetches the first time. Pressing Format on CSS fetches Prettier's core and its CSS plugin, and nothing for JavaScript. The second press is instant, from the cache.

**What a press does,** in `formatCode`:

1. Load the language's formatter. If the download fails, say "Couldn't load the formatter. Check your connection and try again."
2. Format. If the formatter can't read the code, say where it stopped, for example "Couldn't read this as JavaScript at line 1, column 12. Nothing changed." That's the common case for a fragment like `foo: 1, bar: 2`, an object's insides without its braces. Prettier reports the position on the error's `loc`; sql-formatter only puts it in the message, so `errorPosition` reads both.
3. Take off the newline Prettier adds at the end, since a snippet isn't a file.
4. Refuse a result longer than the 20,000-character code limit, since the save would fail with it.

**Undo.** After a format the button becomes Undo format, and the form keeps the code from before it (`beforeFormat` in `SnippetFormModal`). Ctrl+Z can't do this job: when code sets a textarea's value, the browser drops that box's undo history. Typing in the box clears `beforeFormat`, because undoing would then throw that typing away. While the first download runs, the code box is read-only and Save waits, so the result can't overwrite something typed in the meantime. The button is `aria-disabled` during that wait, not `disabled`. Chrome moves focus off a button the moment it becomes disabled, so a keyboard user who pressed Format would land on the page behind the form. `aria-disabled` tells a screen reader it's unavailable while leaving it focusable, and `handleFormat` ignores a press while one is running. Format and Undo format are the same `<button>` element with a different label, so focus stays put when it switches. ✦ Generate, further down the form, keeps focus the same way while Claude writes ([0081](./adr/0081-add-keeping-focus-on-generate-to-1-6.md)), as does every busy button ("Keyboard focus" below).

**The description box waits for Generate the same way.** It's read-only from the press until Claude answers. A *read-only* box can still be focused, selected, and copied from, but typing in it does nothing. Without that, someone who pressed ✦ Generate and then typed "Used on the login page" would see Claude's sentence replace it. Letting you type and then dropping Claude's answer was the other way round, but then a press you asked for, and that counts toward your AI limit, would do nothing. If Claude fails, the box keeps what it had and you can type again. The rest of the form stays editable.

**Save waits for Generate too,** as it does for Format. Saving closes the form, so a Save pressed while Claude was still writing used to store the snippet without the description and drop the answer. The cost is that a stuck request holds Save for about 30 seconds: 15 before it times out, then one retry (`src/lib/ai.ts`). Cancel still works in the meantime, but it throws the edit away. Leaving Save alone was the other choice. It would always be instant, and would lose a description you asked for without saying so. Ryan chose the wait on 2026-12-28.

**Tests.** `format-code.test.ts` runs the real formatters in Node, so the output it checks is what a visitor gets. `e2e/demo.spec.ts` presses Format from the keyboard in a production build, checks the result, that focus stayed on the button, and Undo, and waits for the browser to fetch a script on the press. That wait would time out if Prettier were part of the page's first load.

## Keyboard focus

*Focus* is the element the keyboard is talking to: Enter presses it, and Tab moves on from it. When the focused element can't be focused any more, or leaves the page, the browser doesn't pick a neighbor. Focus falls back to the page itself, and the next Tab starts again from the top. Three pieces stop that from happening ([0082](./adr/0082-keep-keyboard-focus-when-a-button-is-busy-or-its-item-leaves.md)).

**Dialogs.** The preview, the snippet form, the phone folder drawer, the command palette, and the shortcut list move focus in when they open and back to whatever opened them when they close, and make the page behind them inert while they're open (`useDialogFocus`, described under the drawer above).

**Busy buttons are `aria-disabled`, not `disabled`.** Chrome moves focus off a button the moment it becomes `disabled`, so a button that's disabled while it saves would drop a keyboard user at the top of the page. `aria-disabled="true"` tells a screen reader the button is unavailable but leaves it focusable, and clickable too. So every such button spreads `unavailableButton(busy)` from `src/lib/unavailable-button.ts` and keeps its own `onClick` ([0083](./adr/0083-one-helper-for-unavailable-buttons-a-lint-rule-and-a-safari-check.md)):

```tsx
<button onClick={handleDelete} {...unavailableButton(deleting)}>
```

It sets `aria-disabled`, and while the button is unavailable it adds an `onClickCapture` that cancels the click. React runs *capture* handlers as the click travels down from the page to the button, before any `onClick`. Stopping it there means neither the button's `onClick` nor a parent's runs, which matters on a card, since a click anywhere on it opens the preview. The handlers that already ignored a second press, like `useDeleteSnippet`'s `press`, still do, as a backstop.

`disabled` is still used for buttons that can't be pressed and can't have focus when that changes, like Save with nothing to save, which changes while you type in a field. ESLint enforces the split (`eslint.config.mjs`). A `disabled` or a hand-written `aria-disabled` in a component is an error. Each of the four `disabled` buttons that stay has an `eslint-disable-next-line` comment on the line above saying why it's safe. A comment left behind after its `disabled` is gone is an error too.

**Disclosure menus keep focus still on a click.** The Theme menu, a card's Move menu, and a folder's `⋯` menu (`useDisclosureMenu`) move focus to their first choice when they open, and close when focus leaves them. Safari doesn't focus a button you click. It takes focus off the focused choice and gives it to nothing, so the menu used to close on mousedown, and the click on a choice never landed. Picking a theme or a Move destination with a mouse or a tap did nothing in Safari. The folder menu didn't have the bug, since it only closed on a click outside, but it uses the same hook now, so it has the same fix. The menu now cancels `mousedown`'s default action, which stops a click moving focus in every browser. A click on the menu's own button closes it through `close()`, which puts focus back on the button.

**When what had focus leaves, focus goes to what took its place.** Deleting a card removes the button you pressed along with the card. `useKeepFocus` (`src/components/useKeepFocus.ts`) wraps a list and remembers the last thing focused inside it. After each render, if that element is gone and focus fell back to the page, it asks `focusAfterRemoval` (`src/lib/focus-after-removal.ts`) where to go:

- back into the same item, if it's still shown;
- else the next item that's still shown, or the one before it if the removed one was last;
- for a control that wasn't in any item, the first item that's new since the last render, like the folder you just named;
- else the fallback the page marks, like the view's heading.

The page marks its list up for it. `data-focus-item={id}` goes on each item, `data-focus-primary` on the control that gets focus inside it, and `data-focus-fallback` (with `tabIndex={-1}` on a heading) on the fallback. Five lists use it:

| List | Item | Gets focus | Fallback |
| --- | --- | --- | --- |
| Dashboard cards | A card, wrapped in `<div className="contents">` so its preview and edit form count as part of it | The card's title | The view's heading, else the empty state's message |
| Sidebar folders | A folder's row | The row | The + (New folder) button |
| Connect tokens | A token's row | Its Revoke | The "Your tokens" heading |
| Connected apps | An app's row | Its Disconnect | The "Connected apps" heading |
| Toasts | A toast | Its ✕, never its Undo | Where focus was before it went into the toasts |

So deleting the third card from its preview puts focus on the title of the card that's now third. Emptying Recently deleted puts it on the first card of All snippets. Pressing Enter on a new folder's name puts it on the new folder.

Toasts are the one list whose fallback isn't inside it ([0088](./adr/0088-when-a-toast-leaves-focus-goes-to-the-next-toast-or-back.md)). They sit in a corner, apart from the page, and a keyboard user only Tabs into them on purpose. So `useKeepFocus` takes an optional `fallback` function, and `ToastProvider` passes one. It remembers the last element focused outside the toasts with a `focusin` listener, and returns that. If that element has left the page or sits behind a dialog, it returns the page's own fallback, marked `data-focus-fallback="page"`: the view's heading or empty state on the dashboard, "Your tokens" on the Connect page. For example, with three error toasts up, Enter on the first one's ✕ moves focus to the second one's ✕, Enter again to the third's, and Enter once more puts focus back where it was before the toasts. The next toast gets its ✕ rather than its Undo, so clearing toasts with Enter can't undo a delete by accident. It works the same when Undo removes a toast, or when a fourth toast pushes out the oldest one while it has focus.

The hook runs in `useEffect` on purpose. A card's preview closes in the same render the card leaves, and it makes the page usable again in its own effect cleanup. React runs those cleanups before any effect, and an inert element can't take focus.

The Connect page's Make a token and Done swap one panel for another rather than removing a list item, so they focus the replacement directly as it mounts: the new token's Copy, then the name field. The demo checklist's open and close buttons do the same (`focusIfToggled` in `DashboardClient`).

## Command palette and keyboard shortcuts

On the dashboard, ⌘K (Ctrl+K off Apple devices) opens the **command palette**: a search box for Snippr's own contents and actions, like the one in VS Code or Slack. You type a few letters, it lists what matches, and Enter goes there. The "Jump to ⌘K" button in the header opens it too, from 640px wide ([0086](./adr/0086-a-command-palette-and-four-shortcuts-built-on-our-own-hooks.md)). It's hand-built, with no library. Its pieces:

- `paletteCommands` (`src/lib/command-palette.ts`) turns the library into rows, each with a group, a label, faint hint text, extra words to match, and a target saying what it does. Snippets come from the library and the archive (not Recently deleted), folders follow the sidebar's rows, and actions are New snippet, Search snippets, a row per theme, Keyboard shortcuts, Connect (members only), and Sign out, which reads Leave demo for a guest.
- `filterCommands` keeps the rows that match what's typed and ranks them inside each group: the label starting with it, then a word in it starting with it, then the label having it anywhere, then an extra word (a snippet's language or tags) starting with it. Groups never change order. Once anything is typed, the last row is `Ask AI: "..."`, which runs an AI search with those words.
- `CommandPalette` (`src/components/CommandPalette.tsx`) draws it as a `useDialogFocus` dialog with an ARIA **combobox**: a text box that controls a list, where focus stays in the text box and the arrow keys move a highlight. The text box's `aria-activedescendant` names the highlighted row, which is how a screen reader knows to read it. VoiceOver was listened to here too, on 2026-12-30, and was fine. So you can type "deb", press Down, and keep typing. It never runs anything itself: it closes and hands the row to `runCommand` in `DashboardClient`.

`runCommand` opens a snippet by setting the dashboard's `previewId`. If the snippet's card isn't on screen, it first goes to the view the card is in (`viewForSnippet`: Archive, its folder, or Unorganized) and clears the search box, all in one render. Search snippets and Ask AI focus the search box through a counter in state and an effect, not a direct `.focus()`. The palette's `useDialogFocus` cleanup puts focus back where it was as the palette closes, and React runs that before the dashboard's effects, so the effect gets the last word.

The **shortcuts** are `shortcutFor` in `src/lib/shortcuts.ts`, a function from a key press to what it means, and `useShortcuts` (`src/components/useShortcuts.ts`), which listens on the window and calls it:

| Key | Does | When |
| --- | --- | --- |
| ⌘K on Apple devices, Ctrl+K elsewhere | Opens the palette, or closes it from inside | Always, even while typing |
| `/` | Focuses the search box | Not while typing |
| `N` | Opens the new snippet form, or a toast with the cap message when the library is full | Not while typing |
| `?` | Opens the list of shortcuts (`ShortcutsDialog`) | Not while typing |

None of them fire while a dialog is open; the listener checks for anything with `aria-modal="true"`. "Typing" means focus is in a text box, text area, list, or editable text, so "n" in a title is still an n. Only ⌘ counts on a Mac, where Ctrl+K in a text box deletes to the end of the line. Which one the page wants comes from the browser's user agent, through `useIsApple`. Like `useTimeZone`, it's `true` on the server and during hydration and the browser's answer straight after, so a Windows visitor's button says "⌘K" for one frame, then "Ctrl K".

**Typing with an IME.** An *IME* (input method editor) is how Japanese, Chinese, Korean, and other scripts are typed. You type sounds, a list of characters comes up, and Enter confirms the ones you want: "matsu" and Enter becomes 待つ. That Enter belongs to the IME, and so does the Escape that backs out of a choice. So every key handler that acts on Enter or Escape in a text box first asks `isImeKey` (`src/lib/ime.ts`) and ignores the key if it says yes. That covers the dashboard's search box, the two folder name inputs, the phone folder drawer's Escape, the palette, the snippet form's Escape, and the shortcuts. The drawer needs it because a folder name marks its own Escape handled (`preventDefault`) to keep the drawer open, and an IME's Escape now passes through the name unmarked. Before 1.7.1 only the palette, the form, and the shortcuts checked. So an Enter that confirmed 待つ in AI search sent the search on the spot, using one of the hour's calls, and the same Enter in a folder name saved the name half typed ([audit](./audits/2026-12-01.md), finding 4).

Browsers mark these keys in two ways, and `isImeKey` checks both. Chrome and Firefox set `isComposing: true` on the key while a composition is under way. Safari ends the composition just before the confirming Enter's keydown, so that keydown has `isComposing: false`. It still has `keyCode` 229, the code that means "an IME handled this key". `keyCode` is deprecated, but nothing has replaced it for this. `e2e/ime.spec.ts` can't type with a real IME, since a headless browser doesn't have one. Instead it sends the keydown events an IME leaves behind, in both forms, to the search box and both folder inputs. It checks that no search or save goes out and the field stays open and editable, then that a plain Enter still works. At phone width it checks that an IME's Escape in a folder name leaves the drawer open.

`e2e/palette.spec.ts` presses ⌘K or Ctrl+K by the same user-agent check, not Playwright's `ControlOrMeta`, which goes by the machine running the test. Playwright's "Desktop Chrome" says it's on Windows even on a Mac.

## MCP server

`POST /api/mcp` is an [MCP](https://modelcontextprotocol.io) server, so Claude Code, Cursor, and other MCP clients can use the library directly ([0024](./adr/0024-remote-mcp-server-with-personal-access-tokens.md)). It has three tools:

| Tool | What it does | Same rules as |
| --- | --- | --- |
| `search_snippets` | AI search over the whole library except the archive and Recently deleted, counted against the hourly AI limit | `POST /api/snippets/search` |
| `get_snippet` | One snippet by id, only the caller's | the `403` for anyone else's |
| `save_snippet` | Creates a snippet, with the field limits, folder check, and cap | `POST /api/snippets` |

1. The client sends `Authorization: Bearer snippr_...`, or an app connected through OAuth sends `Bearer snippr-access_...`. `signInWithToken` (`src/lib/api-tokens.ts`) hashes it and looks up the hash. No token, an unknown one, a guest's, or a personal one that's gone 90 days without use means `401` before any MCP code runs. Its `WWW-Authenticate` header points an app at OAuth, which is where discovery starts (below). The lookup returns the token's own id and `lastUsedAt` along with its owner, for the next step. For an app, those are its connection's. A personal token's `createdAt` comes back too, for the 90 days.
2. If the token has never been used, or its last use is more than an hour old, the request records the use (`shouldRecordUse` in `src/lib/token-last-used.ts`). The write happens after the response has gone out, so the client never waits on it. Details below.
3. `handleMcpRequest` (`src/lib/mcp.ts`) builds a fresh server for that user, with the tools the token allows ("What a token or connection may do", below), and answers the JSON-RPC request as plain JSON. Nothing is kept between requests, so it works on Vercel's functions. `GET` and `DELETE` get Next's `405`.
4. `search_snippets` and `save_snippet` each build a `Request` for the same function the Route Handler calls. `get_snippet` calls `getSnippet` directly; it has no Route Handler, since the interface already has every snippet. Each tool turns the `Response` back into a tool result. An error's `{ error }` message becomes the tool's error text, and a tool that throws gets the same message the API would send ("Something broke" or "Claude didn't answer"), never the exception's.

Tokens are made and revoked on `/connect`, through `/api/tokens`, which only accepts a browser session. A token is `snippr_` and 32 random bytes, shown once; up to 10 per user; demo guests can't make any. A checkbox on the form decides whether it can save ("What a token or connection may do", below). The Connect page also shows what to paste into Claude Code and Cursor (`src/lib/mcp-config.ts`). Each token's line says when it was made and when it was last used, such as "Made Dec 1, 2026 · Last used Dec 5, 2026", or "Never used" for one no client has signed in with yet. A token nobody has used in a while stands out, so it's easy to spot and revoke, and one that goes 90 days without use stops by itself ("When a personal token stops", below). Under that, a line says when it stops, and another says whether the token can save.

### Two kinds of token

A client can sign in with a *personal token*, which you made and pasted, or an *access token*, which an app got after you pressed Allow ([0093](./adr/0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md)). After sign-in they're the same: the same user, the same tools, the same limits. Either kind can be limited to searching and reading, and then gets two tools instead of three ("What a token or connection may do", below). The difference is in what's checked.

| | Personal token | OAuth access token |
| --- | --- | --- |
| Starts with | `snippr_` | `snippr-access_` |
| Looked up in | `ApiToken` | `OAuthToken`, with its connection |
| Stops working | After 90 days without use, or when you revoke it | After an hour, or when the app is disconnected |
| Also checked | | It's an access token, and it was issued for this address |
| Last use goes on | The token | The connection, since the token is gone within the hour |

**The prefix decides which table to look in,** so every request still makes one lookup. A refresh token (`snippr-refresh_`) makes none. It's only good at the token endpoint, and here it's refused like any other unknown text.

**"Issued for this address" is the *audience* check.** The MCP spec requires it. Each token is stored with the address it was made for, its `resource`, and `/api/mcp` accepts only its own. For example, suppose Snippr later added a second server at `/api/other` with tokens in the same table. A token you allowed for that one would be refused here, even though it's real and unexpired. Today every token is for `/api/mcp`, so the check never fails in practice. It's there so that adding something later can't quietly widen what an old token opens.

**There's no separate check that the app is still connected.** Disconnecting deletes the connection's tokens with it, so the lookup finds nothing, and the next request gets a `401`.

`/api/mcp`'s own address comes from `NEXTAUTH_URL`, and it's read only for an access token or a refused request. If that variable were ever missing, personal tokens would go on working.

### When a personal token stops

A personal token stops working by itself 90 days after its last use, or 90 days after it was made if it's never been used ([0104](./adr/0104-close-1-11-1-and-scope-1-12-to-personal-tokens-that-expire.md)). Each use starts the 90 days again. For example, a token made on October 21 and last used on March 1 stops on May 30. Before 1.12 it would have worked until someone revoked it, however long it sat forgotten in a settings file.

**Going unused is what stops it, not a date you pick.** An app you use never breaks, and the token that stops is the one you forgot. The cost is that a stolen token someone keeps using goes on working until you revoke it. 0104, decision 1, weighs that against a fixed date.

**The rule is one function,** `tokenStopsAt` in `src/lib/token-stops.ts`. It takes the token's `createdAt` and `lastUsedAt` and returns the moment it stops. `tokenHasStopped`, beside it, compares that with the time now, and at that exact moment the token has already stopped. Sign-in and the Connect page both ask `tokenHasStopped`, so the page can't say a token works when `/api/mcp` would refuse it. They have a file of their own, with no imports, because the form on the Connect page runs in the browser and reads `UNUSED_DAYS` for its sentence. It couldn't get that from `api-tokens.ts`, which needs Node's `crypto`.

**Nothing is stored, deleted, or scheduled.** The answer is worked out each time the token is looked up, so there was no migration, and the row stays until it's revoked. `lastUsedAt` is saved at most once an hour ("Recording a token's last use", below), so a token can stop up to an hour before a full 90 days have passed.

**Trying a stopped token doesn't wake it.** `handleMcpRequest` answers a refused token before it gets to recording a use. If a refused request counted, one try would start another 90 days. The one thing that would bring stopped tokens back is raising `UNUSED_DAYS` in the code.

**Sign-in says why it refused.** `signInWithToken` returns `{ ok: true, signIn }`, or `{ ok: false, reason }` with a reason of `unused` or `invalid`. It used to return `null` for every refusal, which left nothing to choose a message by. Only a real token that went unused is `unused`. A guest's is `invalid`, the same as made-up text. The status and the header are the same for both, and the message is what differs ("Discovery", below).

**The Connect page says it before it happens** ([0104](./adr/0104-close-1-11-1-and-scope-1-12-to-personal-tokens-that-expire.md), decision 4). A line under the token's dates gives the day:

```text
Claude Code on my laptop
Made Oct 31, 2026 · Last used Dec 29, 2026
Stops working Mar 29, 2027 unless it's used        [Revoke]
Can search, read, and save
```

Once it has stopped, the line is red and says "Stopped working Dec 25, 2026", and the last line goes, since a stopped token can't search or save. The row stays until you press Revoke. When an app stops connecting, this page is where you'd look, and the token's name says which app it was. The cost is that a stopped token still counts toward the limit of 10. A sentence in the form gives the rule before you make one: "A token stops working once it goes 90 days without being used."

The server decides whether a token has stopped (`src/app/connect/page.tsx`) and sends the browser a yes or no with the moment. If the browser asked its own clock, it could disagree with the HTML the server had just sent. `CreatedDate` still picks the day in your time zone, like the other dates. A screen reader hears the line with Revoke. Connected apps share the row component and don't get the line, because an app that goes 30 days unused leaves the list instead.

**What Claude Code shows,** tried on 2026-12-30 with version 2.1.358, on the local app, with a token whose dates were set back in the local database. The server is listed as failed. `claude mcp get` says "Server rejected the configured Authorization header (HTTP 401)", then "Error detail:" and Snippr's whole message. Asked to search the library, Claude said the token had stopped after 90 days without use, and to make a new one on snippr.dev/connect and replace it in the settings. A token last used 89 days before connected as usual, and its 90 days started again.

**What Cursor shows,** tried the same day with version 3.36.4, the same way. The token first connected as usual, so the setup was known to work. Then its dates were set back and Cursor reconnected. The message is there, but one click away. In Cursor's settings, the server's line says "Error - Show Output". The output is Cursor's log for that server, and it holds Snippr's whole message: "That token stopped working because it wasn't used for 90 days. Make a new one on snippr.dev/connect and put it in this app's settings." The log came from the real run. The words on the settings line were read in Cursor's own code, not seen on the screen.

Cursor's agent doesn't get the message. Cursor gives it a note that says only that the server errored, and to ask the person to check the MCP status in Cursor's settings. So Claude Code can tell you why it stopped, while Cursor sends you to look. Snippr can't change that, because Cursor writes the note. Someone who goes to the Connect page instead finds the token's red "Stopped working" line.

A refused token also makes Cursor try OAuth, since the `401` says where to sign in ("Discovery", below). With a token in its settings, Cursor's log says that failed and that it went back to the `401`, so our message is the error it reports. The refused try left the token's last use where it was.

Apps connected through OAuth aren't part of this. Their refresh tokens have had a rule like it since 1.9: 30 days unused, and the app has to ask again.

**Tests.** `token-stops.test.ts` checks the dates, and a moment on each side of the limit. `api-tokens.test.ts` checks a moment before the limit and exactly on it, a token used long after it was made, a guest's, and that a connection's old last use doesn't stop an app. `mcp.test.ts` checks the message, that the header matches any other bad token's, and that nothing is recorded. `token-store.db.test.ts` checks that the lookup returns both dates from Postgres. `e2e/connect.spec.ts` checks the page and `/api/mcp` together: a token in use, one never used, and one that has stopped, whose row says so, whose request gets the `401`, and which is still stopped after that try.

### What a token or connection may do

A *scope* is the name OAuth gives to what a token may do. For example, an app holding `files:read` might be allowed to read files and refused when it writes one. Snippr has two ([0099](./adr/0099-close-1-9-2-and-scope-1-10-to-a-read-only-connection.md), decision 1), defined in `src/lib/oauth-server.ts`. Personal tokens aren't part of OAuth, but they use the same two names ([0102](./adr/0102-close-1-10-and-scope-1-11-to-read-only-personal-tokens.md), decision 1):

| Scope | Search and read | Save |
| --- | --- | --- |
| `snippets` | Yes | Yes |
| `snippets:read` | Yes | No |

An app's scope is stored on its connection, in `OAuthConnection.scope`, when you press Allow. A personal token's is stored on the token, in `ApiToken.scope`. Every connection made in 1.9 holds `snippets`, which is why the wider one kept that name instead of becoming `snippets:write`: nothing stored had to change. The cost is that the names aren't a matching pair, and a reader has to know `snippets` includes `snippets:read`.

`ApiToken.scope` is required, and its default is `snippets`. A *default* is what the database fills in when an insert doesn't mention the column. It does two jobs here. When the migration ran, it filled in every token that already existed, so nothing anyone had pasted into an app changed. And a migration runs a few minutes before the new code is live, so the old code, which has never heard of the column, could still make a token in between. The alternative was a yes-or-no column, `canSave`, which can't hold a word that means nothing. It would also have kept the same fact in two forms, one for apps and one for tokens, each with its own rule to get right.

**For a token, you choose as you make it** ([0102](./adr/0102-close-1-10-and-scope-1-11-to-read-only-personal-tokens.md), decision 2). The form on the Connect page has the consent page's checkbox, "Let it save new snippets", and it starts ticked there too. It sits between the name and the button, so someone moving through the form with Tab meets the choice before the press that settles it. If the request fails, say because the name was empty, the box stays as you left it. The next token starts ticked again.

Enter on this checkbox does nothing, as on the consent page. Enter in the name field still makes the token, which is what people expect from a form with one text field. The consent page's hidden button would stop both, because it changes what Enter does anywhere in the form. So the checkbox ignores the key itself, with an `onKeyDown` in `src/components/ConnectClient.tsx`. That needs JavaScript, but so does making a token at all.

The page sends the choice as `save`, true or false, and `createToken` (`src/lib/api-tokens.ts`) stores `snippets` or `snippets:read`. For example, `{"name":"Cursor","save":false}` makes a token that can search and read. Two things keep a slip from giving more access than you chose:

- **A request without `save` gets a `400`** and makes nothing (`createTokenSchema` in `src/lib/schemas.ts`). The consent page reads a missing choice as "no", because a browser sends nothing at all for an unticked box in a plain form. This request is JSON, which can say `false`, so there's no need to guess. The one person who'd see the message had the page open from before the checkbox existed, so it tells them to refresh.
- **The store's `create` requires a scope,** though the column has a default. That default may save. If the code could leave the scope out, a mistake would quietly make a token that saves, so TypeScript refuses to compile it.

The three parts shipped in this order: the server learned to refuse a save, the list learned to say which kind each token is, and only then did the form offer the choice. The other way round, someone could have made a "read-only" token that saves.

**Sign-in carries the answer.** `signInWithToken` returns `maySave` with the user. It's `scopeMaySave(scope)` for both kinds, which is true only for exactly `snippets`. Anything else, including text the code doesn't recognize, is false, so a mistake gives less access instead of more. A personal token's scope comes back with the lookup that finds its owner (`findUser` in `src/lib/token-store.ts`), so it costs no extra query. An app's is read from the connection, not the access token, so a refreshed token can never hold more than the Allow that made it.

**What can't save isn't offered the tool.** `mcpServer` registers `save_snippet` only when `maySave` is true. So the model never sees a tool it can't use, and doesn't try and fail.

**It's told why instead** ([0100](./adr/0100-tell-a-read-only-app-why-it-cant-save.md), [0101](./adr/0101-say-saving-is-off-in-the-search-tools-description.md)). A missing tool looks the same as a missing feature unless someone says which it is. When Ryan first tried it in claude.ai on 2026-12-23, Claude saw no save tool, decided Snippr couldn't save at all, and tried to do it through a browser. So for a read-only app or token, the end of `search_snippets`' description says that you turned saving off, and how to turn it on (`SAVING_OFF` in `src/lib/mcp.ts`).

There are two versions, because the way to turn it on differs. An app is disconnected on the Connect page and connected again. A token has nothing to disconnect, and what it may do can't be changed ([0102](./adr/0102-close-1-10-and-scope-1-11-to-read-only-personal-tokens.md), decision 4), so you make a new one and put it in the app's settings in place of the old one. `signInWithToken` already says which kind signed in (`kind`), and that picks the version. On 2026-12-26 Claude Code, signed in with a read-only token on a local copy, was asked to save a snippet. It said saving was turned off when the token was made, and gave those steps. Cursor did the same on snippr.dev that day, which settled what [0102](./adr/0102-close-1-10-and-scope-1-11-to-read-only-personal-tokens.md) had listed as not known yet: whether Cursor shows its model the explanation.

It's in a tool's description, an odd place for it, because that's what every app shows its model. An MCP server can also send *instructions*, a few sentences about itself, when an app connects. That was the first try, and it worked in Claude Code. In claude.ai nothing changed, since it doesn't seem to pass instructions on. With the description in place, claude.ai explained it too, and asked before using a browser. They still say it, for the apps that do, and add that Claude shouldn't save some other way unless you ask. Both are help, not a lock: a model may not follow them. What stops the save is the missing tool, and the `403` below. The text quotes the checkbox on the consent page and the Connect page, so all of them read the label from `SAVE_CHOICE_LABEL` in `src/lib/oauth-server.ts`.

**A save anyway gets a `403`.** An app could still be working from a list of tools it got before it was connected again, or before its token was replaced. So before the MCP library runs, `handleMcpRequest` looks at the body of any request that may not save. If it calls `save_snippet`, an app that connected through OAuth gets:

```text
HTTP/1.1 403 Forbidden
WWW-Authenticate: Bearer error="insufficient_scope", scope="snippets", resource_metadata="https://snippr.dev/.well-known/oauth-protected-resource/api/mcp"

{"error":"This app was connected without saving. To let it save, disconnect it on snippr.dev/connect and connect it again with saving on."}
```

The MCP spec says a server MUST answer too little access with a `403`, and SHOULD name `insufficient_scope` and the scope that was needed (`insufficientScopeChallenge` in `src/lib/oauth-metadata.ts`). Claude reads that error code: it's the only `403` that makes Claude send you back to the consent page to ask for more, which is called *step-up*. Any other `403` it treats as final.

**A personal token's `403` leaves that header out** ([0102](./adr/0102-close-1-10-and-scope-1-11-to-read-only-personal-tokens.md), decision 3):

```text
HTTP/1.1 403 Forbidden

{"error":"This token was made without saving. To save, make a new one on snippr.dev/connect with saving on, and put it in the app's settings in place of this one."}
```

With the header, an app could send you to the consent page to connect a second way, because of a token you made read-only on purpose. For a token the `403` really is final, so it says so. The cost is that tokens and apps get different answers, so there are two cases to test.

**Why the check runs before the library.** Without `save_snippet` registered, the library would answer a call to it with a JSON-RPC error inside a `200`, not a `403`. Once the library has started answering, the status is set. So the check has to read the body first.

**Why it reads a copy.** A request's body is a stream, and a stream can be read only once. The library has an option for a body that's already been read, `parsedBody`, and that was the first plan. But then a body that's too big, or isn't JSON at all, would have to be answered here, with copies of the library's own errors. Instead the check reads a copy of the request (`req.clone()`), with the library's own reader (`readRequestBody`, which stops at the same 4 MB). Anything it can't read, it passes on, and the library gets the original, unread, and answers it as it always has. Only requests that may not save pay for the copy, so any token or connection holding `snippets` takes exactly the path it took before.

**A batch with a save in it is refused whole.** JSON-RPC lets a client send several messages as one JSON array, called a *batch*, like a search and a save in one request. An HTTP request gets one status, so the whole batch gets the `403`, and the search in it doesn't run either. That's easier to reason about than a `403` for a request that half ran.

**The Connect page says which tokens and apps can save.** `tokenStore.list` and `oauthStore.list` each return the stored scope. The page (`toRow` in `src/app/connect/page.tsx`) turns it into a yes or no with the same `scopeMaySave`, and passes only that to the browser, so what each scope means is decided in one place. The row can't disagree with the server about it: a scope nobody recognizes is refused a save at `/api/mcp`, and its row says it can't save. A row says "Can search, read, and save" or "Can search and read, not save" under its dates ("Connected apps and Disconnect", above). Every token made before 1.11 says the first, because the migration gave it `snippets`. There's no way to change it there. To let an app save, or stop it, you disconnect it and connect it again, which is a new connection anyway ([0094](./adr/0094-one-oauth-connection-per-allow.md)). For a token, you make a new one and revoke the old one ([0102](./adr/0102-close-1-10-and-scope-1-11-to-read-only-personal-tokens.md), decision 4).

**For an app, you choose on the consent page.** Untick "Let it save new snippets" before pressing Allow and the connection is stored as `snippets:read` ("Whether it may save", under "The consent page"). `/api/mcp` learned to refuse a save before that checkbox was built, so that no deploy offered read-only without enforcing it.

**Tests.** `mcp.test.ts` checks the tool list, the search tool's description, and the instructions for each scope, the `403`, and the batch, for apps and for personal tokens. `api-tokens.test.ts` checks which scopes let a token save, that a ticked and an unticked box each store the right one, and that a request without the choice gets a `400` and makes nothing. `token-store.db.test.ts` checks the column's default on Postgres, with an insert that leaves the column out, the way the old code does, and that the list returns each token's scope. `oauth-authorize.test.ts` checks every pairing of what was asked for and what was ticked. `oauth-tokens.db.test.ts` refreshes a read-only connection three times on Postgres and checks it still can't save. `e2e/oauth.spec.ts` does the whole thing in a browser: it unticks the box, reads `snippets:read` in the token answer, finds no save tool, gets the `403` before and after a refresh, and finds the line on the Connect page. `e2e/connect.spec.ts` checks both lines, on a token's row and on an app's, and that the row's button reads them out. It also makes a read-only token with the form, from the keyboard, and checks its row, its two tools, and its `403`.

### Discovery

An app that speaks OAuth, like Claude Code added without a header, is given one thing: `https://snippr.dev/api/mcp`. *Discovery* is how it gets from that address to the consent page and the token endpoint, without anyone typing them in ([0093](./adr/0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md), "How it fits together"). It takes three requests, and each answer points at the next.

**1. The `401`.** The app calls `/api/mcp` with no token and gets:

```text
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer resource_metadata="https://snippr.dev/.well-known/oauth-protected-resource/api/mcp", scope="snippets"
```

`WWW-Authenticate` is the header HTTP uses to say how to sign in. `resource_metadata` is where to read more, and `scope` is what to ask for. It names only `snippets`, the wider of the two scopes, so that an app asks for everything and you decide about saving on the consent page. Both documents below list the two. A request that sent a token that didn't work gets `error="invalid_token"` as well, as RFC 6750 asks. One that sent none gets no error code, since it hasn't done anything wrong yet. `bearerChallenge` in `src/lib/oauth-metadata.ts` writes the header.

**2. The protected resource metadata** (RFC 9728). A *protected resource* is what a token unlocks, here `/api/mcp`. Its document says who hands out tokens for it:

```json
{
  "resource": "https://snippr.dev/api/mcp",
  "authorization_servers": ["https://snippr.dev"],
  "scopes_supported": ["snippets", "snippets:read"],
  "bearer_methods_supported": ["header"],
  "resource_name": "Snippr"
}
```

The address is `/.well-known/oauth-protected-resource` followed by `/api/mcp`, because RFC 9728 puts the resource's own path after the well-known part. `/.well-known/` is a folder name the web set aside for documents like this, so a program knows where to look without being told. `resource` must equal the address the app was given, letter for letter, or claude.ai stops. That's why it comes from `NEXTAUTH_URL`, like every address here, and never from the request's `Host` header, which a client can set to anything.

**3. The authorization server metadata** (RFC 8414). The app takes the first of `authorization_servers` and reads `/.well-known/oauth-authorization-server` there:

```json
{
  "issuer": "https://snippr.dev",
  "authorization_endpoint": "https://snippr.dev/oauth/authorize",
  "token_endpoint": "https://snippr.dev/api/oauth/token",
  "scopes_supported": ["snippets", "snippets:read"],
  "response_types_supported": ["code"],
  "grant_types_supported": ["authorization_code", "refresh_token"],
  "code_challenge_methods_supported": ["S256"],
  "token_endpoint_auth_methods_supported": ["none"],
  "client_id_metadata_document_supported": true,
  "authorization_response_iss_parameter_supported": true
}
```

Each line tells the app one thing. It sends you to `authorization_endpoint`, the consent page, and trades the code at `token_endpoint`. `S256` is the PKCE method, and the MCP spec tells a client to stop if it isn't listed. `none` means the app has no secret to send. `client_id_metadata_document_supported` says the app names itself by the address of its own document, which `src/lib/oauth-clients.ts` checks ("Which apps may ask"). There's no `registration_endpoint`, so an app can't register any other way. `issuer` must equal the address in `authorization_servers`, and it's also the `iss` the consent page sends back with a code.

**Why two documents and not one.** OAuth keeps the thing a token unlocks separate from the thing that hands tokens out, because they're often different services. A company's MCP server might send apps to Okta for tokens, say. Here both are Snippr, so the first document points straight back at the same site.

**The routes are public.** `src/app/.well-known/oauth-protected-resource/api/mcp/route.ts` and `src/app/.well-known/oauth-authorization-server/route.ts` answer `GET` with the same JSON for everyone, built by `resourceMetadata` and `authorizationServerMetadata` in `src/lib/oauth-metadata.ts`. They're two of the named exceptions to the route rule in `CLAUDE.md`: they look up no user and read nothing from the database. They're still wrapped in `withErrors`, so a missing `NEXTAUTH_URL` is a logged `500`, not Next's empty one.

**A client with a token skips all of this.** Claude Code and Cursor set up with `Authorization: Bearer snippr_...` send it on the first request, get a `200`, and never see the `401`. So every personal token kept working the day discovery was turned on.

**The `401`'s message depends on the token.** For a personal token, or none, it's "That token doesn't work. Make a new one on snippr.dev/connect." For a personal token that went 90 days without use, it's "That token stopped working because it wasn't used for 90 days. Make a new one on snippr.dev/connect and put it in this app's settings." Its setup used to work, so without the reason you'd be left guessing what you broke ([0104](./adr/0104-close-1-11-1-and-scope-1-12-to-personal-tokens-that-expire.md), decision 5). Only someone holding the real token can get that answer, so it gives nothing away. For an app's token it's "That access token has run out, or its app was disconnected. Refresh it, or connect the app again." The prefix says which kind was sent (`snippr-access_` or `snippr-refresh_`). The old message told an app to make a personal token, which is the wrong fix for an access token whose hour ran out. An app reads the header, not the message, so this is for the person looking at the app's error.

**Tests.** `oauth-metadata.test.ts` checks both documents against the MCP SDK's own schemas, made strict so a misspelled field fails. Then it runs the SDK's client discovery, the code Claude Code is built on, from `https://snippr.dev/api/mcp` alone, with a fake fetch that answers only the two right addresses. A document at the wrong path would fail there. `mcp.test.ts` reads the `401`'s header with the SDK's own parser. `e2e/oauth.spec.ts` does all three requests against the real build, then goes on through the consent page, the trade, a refresh, and Disconnect (`docs/DEVELOPMENT.md` describes it).

### Recording a token's last use

Each token's `lastUsedAt` column says when an MCP request last signed in with it ([0092](./adr/0092-close-1-7-2-and-scope-1-8-to-two-small-things-a-visitor-sees.md), decision 3). Two things keep it cheap.

**At most one write an hour per token.** A client like Claude Code can make several MCP requests a second while it works, and writing the time on each would be a database write per tool call. So `shouldRecordUse` (`src/lib/token-last-used.ts`) only says yes when the stored time is empty or more than an hour old. For example, a token last used at 9:00 gets no write from a request at 9:40, and a new time from one at 10:01. The page shows a day, not a time, so a date up to an hour behind looks the same. Two requests that arrive together can both see an old time and both write. That's harmless: they write nearly the same moment.

**The write runs after the response.** `after` from `next/server` takes a function and runs it once the response has been sent. On Vercel it keeps the function's process alive until that work finishes (Vercel calls this `waitUntil`), and under `next start` the Node server simply runs it. For example, a `tools/list` request gets its tool list back first, and the `UPDATE` follows a few milliseconds later. `handleMcpRequest` doesn't import `after` itself. It takes it as `afterResponse` in its dependencies, along with the write as `recordTokenUse`, and the route passes in the real ones (`src/app/api/mcp/route.ts`). That keeps `src/lib/mcp.ts` free of Next, so the unit tests can hand it a function that holds the work and run it when they choose. That's how `mcp.test.ts` checks that the response came back before anything was written.

A request records a use whatever it asked for, even a tool call that fails, since the token did sign in. A refused token records nothing. An app's use is recorded by the same rules, on its connection, through `oauthStore.recordUse`. If the write fails, the error is logged ("Couldn't record a token's use") and the request has already succeeded: a date a little behind matters less than a failed tool call. The write, `tokenStore.recordUse`, matches on the token's id and its owner's id, both from the lookup and never from anything the client sends. It uses `updateMany` rather than `update`, so a token revoked between the lookup and the write matches no row instead of throwing.

`e2e/connect.spec.ts` checks the whole path: a new token says "Never used", a request to `/api/mcp` with it, then a reload shows "Last used" with today's date. The write lands after the response, so the check reloads and retries for up to 10 seconds.

## Styling

Components are styled with Tailwind, but never with its palette ([0027](./adr/0027-one-default-identity-and-an-8-bit-theme-on-semantic-tokens.md)). `globals.css` defines design tokens as CSS variables named by role: surfaces (`page`, `surface`, `surface-raised`, `code`), lines, three text levels (`fg`, `fg-muted`, `fg-subtle`), accent, inverse, danger, warning, display, title, and body fonts, three corner radii, a border width, shadows, and a few the 8-bit theme uses and the default leaves off (a page pattern, uppercase controls, a lip under primary buttons). `@theme inline` turns them into utilities (`bg-surface`, `text-fg-muted`, `rounded-box`, `shadow-popover`) that read the variable at runtime, so a theme only has to override the variables. Tailwind's own palette is switched off, so `bg-gray-800` builds to nothing, and a test fails on any palette class in a `.tsx` file.

The default identity is "cut and keep" ([0028](./adr/0028-cut-and-keep-as-the-default-identity.md)): blue-black ink surfaces, warm off-white text, one tangerine accent, Space Grotesk for the wordmark and page headings (`font-display`), Geist for everything else, and Shiki's `ayu-dark` for code. The logo is `src/components/LogoMark.tsx`, which takes its colors as props so the headers, the favicon (`icon.tsx`), the Apple touch icon (`apple-icon.tsx`), and the Open Graph image all draw the same shape.

Those images are drawn by `next/og` at build time and can't read CSS, so `src/lib/theme-tokens.ts` holds a copy of the default theme's colors, and a test keeps it equal to `globals.css`. The same test checks the main text and background pairings against WCAG AA (`src/lib/contrast.ts`). `next/og` can't use `next/font` either, so the Open Graph image loads its fonts from `assets/fonts`.

The 8-bit theme is a `[data-theme="8bit"]` block in `globals.css` that overrides every color token, plus the shape and type ones ([0030](./adr/0030-commit-the-8-bit-theme-to-sweetie-16-and-pixel-ui-text.md)): the Sweetie 16 palette on a dot grid, square corners, three-pixel borders, hard shadows, buttons with a lip, Press Start 2P for headings and titles, and VT323 for interface text. Code stays in Geist Mono. The Wordmark draws pixel scissors instead of the bracket in this theme. The contrast test runs every pairing against it too, reading its values straight from the CSS ([0029](./adr/0029-remember-the-theme-in-a-cookie-and-highlight-code-in-both.md)).

The light theme is a `[data-theme="light"]` block ([0078](./adr/0078-a-light-theme-and-a-theme-menu-in-the-header.md)). It's the default identity turned over: a paper page, ink text in three levels, and the tangerine accent kept as the button color but darkened to burnt orange (`#a83a06`) wherever it's text, since bright tangerine on paper is about 2:1. Shape and type come from the default. One thing works the other way round from the dark themes. There, "raised" means lighter, so a form field is a lighter box on a darker card. On paper, a lighter box on a near-white card disappears. So in the light theme, cards and dialogs are near white, and `surface-raised` (form fields, tag chips, menus, toasts) is a tint of the page, darker than the card it sits on, like the code block.

The synthwave theme is a `[data-theme="synthwave"]` block ([0079](./adr/0079-a-synthwave-theme-in-sunset-pink-with-a-neon-glow.md)). Hot pink buttons on a deep purple page, with cyan for the focus ring and the big calls to action. Text on both is the page's purple, since white on hot pink fails 4.5:1. Its colors are only half of it. It also sets four shape tokens that 8-bit uses for its drop shadow, button lip, card shadow, and dot grid, and here they make the neon. The wordmark, the pink buttons, and a dragged card get a pink glow: a shadow with no offset and only blur, like `0 0 14px rgb(255 62 165 / 0.45)`, so it reads as light coming off the edge rather than a shadow under it. The page gets a 48-pixel grid of faint lines and a pink haze at the top, drawn with CSS gradients in `--page-pattern`. Fonts and corners are the default's.

Each theme also sets `color-scheme`, a CSS property that tells the browser whether to draw its own parts light or dark: scrollbars, the list a `<select>` opens, checkboxes. The default, 8-bit, and synthwave say `dark`, light says `light`. For example, the language list in the snippet form opens dark on the default theme and light on the light one.

`src/lib/theme.ts` holds the list of themes (`THEMES`, in the order the picker shows them) and their names (`THEME_NAMES`). The contrast test builds its list from `THEMES`, so a theme added there gets every check without anyone adding it to the test: each color token overridden, and every pairing at 4.5:1. The default is no attribute and no cookie. Its block's selector is `:root, [data-theme="default"]`, and the second half exists only for the picker's swatches, below.

The picker (`ThemePicker` in `src/components/ThemePicker.tsx`) is a Theme button in the header of the dashboard and the landing page, at every screen width. It opens a list of the themes, each with a swatch, and the one in use ticked and marked `aria-current`. A swatch is a small square of a theme's page color with a strip of its accent. Its inner span carries that theme's `data-theme`, so the CSS gives the span that theme's tokens even while the page is in another. For example, in the light theme the 8-bit swatch is drawn with `data-theme="8bit"` and shows the 8-bit navy and yellow, and no color is copied into the component. Picking a theme writes a `snippr-theme` cookie and the attribute in the browser, with no request. The root layout reads the cookie, so the server draws the page in the chosen theme from the first frame; that's also why every page is dynamic, though the generated images are still made at build time. The list opens and closes like Move on a card, through the same hook, `useDisclosureMenu` (see the Move button under "Loading the dashboard").

On a phone, a member's dashboard header doesn't fit on one row: wordmark, Folders, avatar, Theme, Connect, and Sign out, all the more in 8-bit's wide type. So the header wraps. The buttons drop to a second row, kept to the right, and none of their labels breaks across two lines. A demo guest's header has fewer buttons and still fits on one row. `e2e/theme.spec.ts` signs in a member at 375 pixels and checks every theme for anything off the edge.

Code is highlighted with every palette in one pass: Shiki writes `ayu-dark` inline and each other theme's color beside it as a variable, `--shiki-light`, `--shiki-8bit`, and `--shiki-synthwave`. One rule per theme in `globals.css` switches to its variable. The light palette is hand-made (`src/lib/shiki-light.ts`), like the 8-bit one, because none of Shiki's bundled light themes passes 4.5:1 on every color against the light code background. Synthwave's isn't: it's Synthwave '84, which Shiki bundles, loaded by name (`src/lib/shiki-synthwave.ts`). Its red falls just short of 4.5:1 on the theme's own background, but Snippr draws the code background itself and synthwave's is darker, so every color passes. `shiki-synthwave.test.ts` checks them as Shiki loads them. Some have an alpha channel, for example `#ffffffee`, white at 93%, so the test blends each over the background before measuring, because that blend is the color a reader sees.

## Code map

```
.github/workflows/ci.yml        CI: formatting, lint, types, unit tests, migrations, store tests, e2e, dependency audit
.git-blame-ignore-revs          Formatting-only commits for git blame to skip
assets/fonts/                   Font files and licenses for the Open Graph image, which can't use next/font
.prettierignore                 What Prettier leaves alone: Markdown, the lockfile
docker-compose.yml              Local Postgres for development and tests
docs/images/                    The README's screenshots and GIF, made by e2e/readme-images.ts
docs/releases/                  Release notes, one file per GitHub Release (v1.1.md), published with gh release create
e2e/
├── connect.spec.ts             A member makes and revokes tokens from the keyboard, and focus follows each swap and removal; a token's dates follow the reader's time zone; a token's row says whether it can save, and when it stops, and a stopped one gets a 401; a token made with saving unticked gets two tools and a 403; Enter makes a token from the name field and not from the checkbox; two connected apps disconnected from the keyboard, and their tokens refused
├── demo-starts.ts              Not a test: clearDemoStarts, which each test that starts a demo calls first so a retry isn't refused by the demo limit (ADR 0090)
├── fake-claude.ts              Not a test: a copy of the fake Claude's description, for the specs that check it, since they can't import the fake
├── fake-oauth-app.ts           Not a test: a fake app on port 3102 that serves its client document and the page Allow sends you back to, for oauth.spec.ts
├── demo.spec.ts                End-to-end test: demo, open a card from its title button and reach a folder's ⋯ from the keyboard, open and close its menu and delete a folder with the arrow keys, create, search, drag into a folder, move a card with Move from the keyboard and back with the mouse, drag back out through a hidden Unorganized, drag a card onto a hidden Archive row, the edit form's Save clear of a toast on two short laptop windows, Format and Undo format from the keyboard, archive and unarchive a card, the hint on trying to drag an archived card and a click on it still opening the preview, the armed Delete counting a folder's archived snippets in its note and its description, Tab stays in dialogs, prompts wrap and code doesn't, the demo's used-up-AI message, every line of Things to try ticking, and the list staying closed
├── ime.spec.ts                 Enter and Escape an IME is using, in both browsers' forms, don't search, save, or close a folder name
├── oauth.spec.ts               An app finds OAuth from /api/mcp's 401, is allowed, trades its code, saves through /api/mcp, refreshes, and is disconnected; an app connected without saving, and one that never asked to; Enter on the saving checkbox answers nothing, with JavaScript on and off; saving stays unticked when Allow has to be tried again; a refresh token used twice; the consent page signed out, Deny, an unknown app, the limit of 20, and a guest
├── palette.spec.ts             A member opens snippets (one in another folder, one archived), a folder, a theme, the shortcut list, and an AI search from the palette, with the arrow keys; /, N, and ? from the page, and none of them while typing or with a dialog open; AI search and ✦ Generate answered by the fake Claude through the real routes; the description box and Save waiting until Generate is done
├── phone.spec.ts               The dashboard at phone width: no sideways scroll, folder drawer as a dialog (focus in and back, the page inert, Escape in a rename leaves it open, a backdrop tap closes it), Things to try's Move wording, and its tick from Move, deleting the open folder in the drawer leaves the drawer and AI results up, delete from card, preview, and form in one press each, undo one from the toast, the next dialog's buttons sitting above that toast, then restore one from Recently deleted, delete one forever, and empty the rest
├── readme-images.ts            Not a test: takes the README's screenshots and GIF (npm run readme-images)
├── screen-words.spec.ts        A member archives their only snippet and opens an empty folder with a mouse, on a phone, and on a wide touch screen: the words name the sidebar or Folders, and Drag or Move, to match
├── theme.spec.ts               The themes at phone width: 8-bit survives a reload, Light and Synthwave recolor code, nothing scrolls sideways, and a member's header fits in every theme
└── toast-focus.spec.ts         A member dismisses toasts from the keyboard: focus goes to the next toast's ✕, then back where it was, also after Undo
eslint.config.mjs               Next's lint rules, plus the one that makes busy buttons use unavailableButton (ADR 0083)
playwright.config.ts            Runs the e2e tests against a production build on port 3100, with a fake Claude on 3101 and the fake app's host trusted
playwright.browsers.config.ts   The same tests in WebKit and Firefox, by hand (npm run test:e2e:browsers)
playwright.images.config.ts     The same build and database, for readme-images.ts only, with the real Claude
prisma/
├── migrations/                 SQL migrations, starting from the 0_init baseline
└── schema.prisma               Data model (source of truth)
scripts/
├── check-db.mjs                Stops database scripts aimed at a remote database
├── db-guard.mjs                The rules it follows (tested)
├── deploy-migrations.mjs       Applies pending migrations during production builds
├── migrate-gate.mjs            Which builds migrate: only Vercel production (tested)
├── e2e-db.mjs                  Wipes and migrates the end-to-end database
├── e2e-guard.mjs               Keeps that to a local database named *_e2e (tested)
├── fake-claude.mjs             A fake Anthropic API the e2e build talks to, with answers a test can predict (tested)
├── test-db-guard.mjs           The rule for any database a test run wipes (tested)
├── test-db-reset.mjs           Wipes and migrates the store tests' database
└── test-db-worker-check.mjs    Re-checks it inside each test worker
src/
├── app/
│   ├── page.tsx                Landing page; signed-in users go to /dashboard
│   ├── login/page.tsx          Sign-in page
│   ├── actions/start-demo.ts   Server Action: create a guest and sign in as it
│   ├── actions/answer-oauth-request.ts  Server Actions: Allow and Deny on the consent page (logic in lib/oauth-authorize.ts)
│   ├── dashboard/page.tsx      Server Component: auth check + data load
│   ├── connect/page.tsx        MCP tokens: make one, see what to paste, revoke; connected apps with Disconnect
│   ├── oauth/authorize/page.tsx  The consent page: may this app use your snippets? (logic in lib/oauth-authorize.ts)
│   ├── .well-known/            The two public OAuth discovery documents (built in lib/oauth-metadata.ts)
│   ├── layout.tsx              Root layout, fonts, metadata and link previews, the theme from its cookie
│   ├── error.tsx               What a page that throws shows: retry, a way home, a log reference (tested)
│   ├── opengraph-image.tsx     Link preview image, rendered at build time from the theme tokens
│   ├── icon.tsx, apple-icon.tsx  Favicon and home screen icon, drawn from LogoMark at build time
│   ├── globals.css             Tailwind v4 entry, the design tokens, global styles
│   └── api/
│       ├── auth/[...nextauth]/ NextAuth handler
│       ├── connections/        Disconnect an app connected through OAuth (logic in lib/oauth-connections.ts)
│       ├── folders/            Create, rename, and delete folders (logic in lib/folders.ts)
│       ├── mcp/                MCP server, signed in by token (logic in lib/mcp.ts)
│       ├── oauth/token/        Trades an app's code or refresh token for new tokens (logic in lib/oauth-tokens.ts)
│       ├── tokens/             Make and revoke MCP tokens (logic in lib/api-tokens.ts)
│       ├── trash/              Empty Recently deleted (logic in lib/snippets.ts)
│       └── snippets/
│           ├── route.ts        Create, edit, delete, and restore snippets, and delete forever (logic in lib/snippets.ts)
│           ├── search/         AI search (logic in lib/ai-search.ts)
│           └── describe/       AI descriptions (logic in lib/ai-describe.ts)
├── components/
│   ├── DashboardClient.tsx     Interactive dashboard, DnD context (tested: two server renders give the cards the same ids)
│   ├── ConnectClient.tsx       The Connect page's token form, new-token panel, and the lists of tokens and connected apps
│   ├── ConsentForm.tsx        Allow, Deny, and the saving checkbox on the consent page, and a guest's way out of the demo
│   ├── FolderSidebar.tsx       The Library panel (a drawer on phones): All snippets, Unorganized, Archive, Recently deleted, then folders indented under them; collapses to an icon rail whose rows are still drop targets (tested: when Unorganized and Archive show, including mid-drag, the count's color under a drag, the rail's names and letters, and that only the open row is `aria-current`)
│   ├── FolderMenu.tsx          A folder's ⋯ button and its Rename and two-step Delete
│   ├── MoveMenu.tsx            A card's Move button and its list of places, for moving without a drag
│   ├── useConfirmPress.ts      Press twice to confirm, for a folder's Delete, Delete forever, Empty, Revoke, and Disconnect (rules in lib/confirm-press.ts)
│   ├── useDragHint.ts          The toast when someone tries to drag an archived or deleted card: follows a mouse press past DRAG_DISTANCE, once per press, and swallows the click that ends it (rules in lib/drag-hint.ts)
│   ├── useDisclosureMenu.ts    A button that opens a list: focus, arrow keys, Escape, click outside, and clicks inside that don't move focus (Safari); for Move, Theme, and a folder's ⋯
│   ├── ScreenWords.tsx         Two versions of a line, one for screens with the sidebar or dragging and one for those without, picked by CSS
│   ├── SnippetCard.tsx         Draggable card with edit, move, copy, archive, and delete; in Recently deleted, restore, copy, and delete forever; a click or its title button opens the preview, whose open state the dashboard keeps; an archived or deleted card doesn't drag and says why when someone tries (tested: a deleted card's countdown for a member, and none for a guest)
│   ├── CommandPalette.tsx      The ⌘K palette: a combobox dialog whose arrow keys move a highlight while focus stays in the text box
│   ├── ShortcutsDialog.tsx     The list of keyboard shortcuts, opened with ? or from the palette
│   ├── useShortcuts.ts         Listens for the dashboard's shortcuts; useIsApple, which says ⌘ or Ctrl
│   ├── SnippetCardView.tsx     Card markup only, an <article> named by its title, shared with the landing page; the title is a button where the card opens
│   ├── CreatedDate.tsx         When a snippet, token, or connected app was made, or a token or app last used, or when a token stops, on the card, the preview, and the Connect page, in the reader's time zone
│   ├── useTimeZone.ts          The browser's time zone, or UTC on the server and during hydration
│   ├── SnippetModal.tsx        Preview, highlighted in the browser, plain code if that fails
│   ├── useCopy.ts              Copy button shared by the card, the preview, and the Connect page, toast if it fails
│   ├── useArchiveSnippet.ts    One-press archive and unarchive, shared by the card and preview
│   ├── useDeleteSnippet.ts     Delete shared by the card, preview, and edit form: one press to Recently deleted with Undo in the toast, or two-step forever from there
│   ├── useRestoreSnippet.ts    Restore from Recently deleted, shared by the card and preview
│   ├── EmptyTrashButton.tsx    Two-step Empty beside the Recently deleted heading
│   ├── useDialogFocus.ts       Focus into the preview, the form, the phone folder drawer, the palette, and the shortcut list, the page behind inert while open, focus back on close
│   ├── useKeepFocus.ts         Keeps focus in a list when what had it leaves: the cards, the sidebar's folders, the Connect page's tokens and apps, the toasts
│   ├── Toaster.tsx             ToastProvider and useToast(), dashboard and Connect page; a toast's button, its timer pausing on hover or focus, and focus kept when one leaves
│   ├── DemoButton.tsx          "Try the demo" form on the landing page
│   ├── SnippetFormModal.tsx    New and edit form, labelled fields, unsaved-change guard (click outside, Escape), delete when editing, buttons in a sticky bar, Format and Undo format
│   ├── tags-render.test.ts     A snippet saved with a repeated tag shows it once on the card and the preview
│   ├── accessible-names.test.ts  Fields and buttons on the snippet forms, preview, dashboard, palette, and shortcut list have names, except the folder name inputs, which only appear after a click; no control on the dashboard is inside another, and a card is an article opened by its title
│   ├── LogoMark.tsx            The logo, colors passed in, and the Wordmark for page headers
│   ├── ThemePicker.tsx         ThemeProvider, useTheme (also used by the palette), and the Theme menu with a swatch per theme: cookie and data-theme, in the browser
│   ├── ThingsToTry.tsx         The demo's checklist, TryProvider, and markTried(), which ticks a line in the cookie
│   └── LoginButton.tsx         GitHub and Google buttons, and where to go once signed in
├── lib/
│   ├── ai.ts                   The one Claude client: model, timeout, retries, askClaude()
│   ├── ai-describe.ts          /api/snippets/describe: sign-in, validation, rate limit, in order (tested)
│   ├── ai-results.ts           AI search results as ids, looked up in the current snippets (tested)
│   ├── ai-search.ts            /api/snippets/search and the MCP search tool (tested)
│   ├── accessible-names.ts     unnamedControls: fields and buttons with no name in rendered HTML; controlsInsideControls: a control inside another (tested)
│   ├── ai-usage.ts             Atomic AI usage counters: per user, per guest address and day, all guests per day (SQL, tested against Postgres)
│   ├── api-client.ts           callApi: how components call the API and read its errors (tested)
│   ├── api-tokens.ts           MCP tokens: make, hash, revoke; sign in by Bearer header with a personal or OAuth access token, and say which signed in, or why not (tested)
│   ├── api-errors.ts           The error shape, 401 and 429 responses, the withErrors wrapper (tested)
│   ├── auth.ts                 NextAuth config, verified-email check, currentUser()
│   ├── card-drop.ts            What dropping a card on a folder, Unorganized, or Archive does; the Move menu's places; what a screen reader hears during a drag (tested)
│   ├── card-keys.ts            What screen readers hear on a card's title button (tested)
│   ├── create-lock.ts          withUserLock: the per-user advisory lock every capped create runs under (docs/adr/0025)
│   ├── confirm-press.ts        Arm on the first press, act on the second, and disarm after 3 seconds or on request (tested)
│   ├── contrast.ts             WCAG contrast ratio between two colors (tested)
│   ├── clipboard.ts            copyText: whether a copy actually landed (tested)
│   ├── command-palette.ts      The palette's rows, how a query ranks them, Ask AI, and the view a snippet lives in (tested)
│   ├── demo.ts                 Starting a demo: seed, IP limit, cookie name (tested)
│   ├── demo-store.ts           Database side of starting a demo, and its cleanup (cleanup tested against Postgres)
│   ├── drag-hint.ts            DRAG_DISTANCE, shared by the drag sensor and the hint; whether a pointer moved past it, which presses count, and the hint's words (tested)
│   ├── dialog-focus.ts         focusDialog: focus in and back to an opener still on the page; inertOutside, which spares live regions and a `data-backdrop` (tested)
│   ├── email-case.ts           Lowercases emails in the NextAuth adapter (tested)
│   ├── email-verification.ts   Provider email verification (tested)
│   ├── empty-state.ts          What the dashboard says when there are no cards to show, with a second wording where the first needs a sidebar or a drag (tested)
│   ├── field-limits.ts         Field limits and the language list, shared with the UI
│   ├── focus-after-removal.ts  Which item gets focus when the focused control leaves the page: the one that took its place (tested)
│   ├── folder-cap.ts           Folder cap: 50 per member, 10 per guest (tested)
│   ├── folder-delete.ts        What the folder menu says before and after a delete, and each folder's archived count (tested)
│   ├── folder-name-input.ts    What Enter and blur do in the folder name input (tested)
│   ├── folders.ts              /api/folders: sign-in, validation, then the cap or ownership (tested)
│   ├── folder-ownership.ts     Folder ownership check for snippet writes (tested)
│   ├── format-code.ts          The Format button: which languages it covers, loading each formatter on first press, and the sentence a failure shows (tested, against the real formatters)
│   ├── guest.ts                Guest expiry and no-linking rules for the adapter (tested)
│   ├── highlight.ts            Shiki passed in: card previews, every theme's colors, null instead of a throw, which languages wrap (tested)
│   ├── ime.ts                  isImeKey: whether a key press is an IME's, by isComposing or Safari's keyCode 229 (tested)
│   ├── keyword-search.ts       The dashboard's plain search box, spaces around the query ignored (tested)
│   ├── landing-samples.ts      Sample snippets, and the AI search and MCP examples, for the landing page (tested)
│   ├── latest-only.ts          Keeps only the latest request's answer, for AI search (tested)
│   ├── library-types.ts        The Snippet and Folder types the components share
│   ├── library-store.ts        Database side of snippets.ts and folders.ts (tested against Postgres)
│   ├── mcp.ts                  The MCP server: token sign-in, three tools on the API's functions, and the 403 for a save without the scope (tested)
│   ├── mcp-config.ts           What to paste into each MCP client (tested)
│   ├── open-view.ts            Whether the open view's row has left the sidebar, so the dashboard falls back to All snippets (tested)
│   ├── oauth-authorize.ts      The consent page's rules: check an app's request, then Allow or Deny; which scope gets stored; keeping saving unticked for a second try; the 20 app limit; the host it names (tested)
│   ├── oauth-clients.ts        Which apps may ask to connect through OAuth: trusted hosts, the app's document, its return addresses, and the test build's one extra host (tested)
│   ├── oauth-connections.ts    Disconnect from the Connect page: the route's 401, 400, and 403 (tested)
│   ├── oauth-metadata.ts       Discovery: the two metadata documents, the 401's WWW-Authenticate header, and the 403's (tested, also with the SDK's own client)
│   ├── oauth-server.ts         The OAuth server's own address from NEXTAUTH_URL, HTTPS outside localhost, its paths, its two scopes and which one may save, the saving checkbox's label, and its tokens' prefixes (tested)
│   ├── oauth-store.ts          OAuth connections, codes, and tokens: single use, rotation, cleanup, and the lock Allow runs under (tested against Postgres)
│   ├── oauth-tokens.ts         The token endpoint's rules: PKCE, new pairs, and disconnecting on a second use (tested, also against Postgres)
│   ├── provider-tokens.ts      Keeps GitHub's and Google's tokens out of the database (tested)
│   ├── rate-limit.ts           Rate-limit windows and decisions, member and guest AI limits, each address's daily share, the guests' daily ceiling (tested)
│   ├── request-body.ts         Reads a JSON body and checks it against a schema, or returns a 400 (tested)
│   ├── return-path.ts          Where signing in leads: the dashboard, or back to the consent page (tested)
│   ├── security-headers.ts     Headers on every response, applied in next.config.ts (tested)
│   ├── session-tokens.ts       Stores session tokens as their SHA-256, for NextAuth and the demo (tested, and against Postgres)
│   ├── sign-in-errors.ts       Login error messages (tested)
│   ├── site.ts                 Site URL, name, and description for metadata (tested)
│   ├── snippet-form.ts         The snippet form's starting fields, change check, request body, and whether to say "code" or "prompt" (tested)
│   ├── snippet-date.ts         "Nov 16, 2026", always with the year, in a given time zone (tested)
│   ├── snippet-cap.ts          Snippet cap: 50 per member, 10 per guest (tested)
│   ├── snippets.ts             /api/snippets: sign-in, validation, then the cap or ownership; restore, delete forever, and /api/trash's empty (tested)
│   ├── schemas.ts              zod schemas for every request body (tested)
│   ├── shiki-8bit.ts           The 8-bit theme's syntax colors (tested: AA on the code background)
│   ├── shiki-light.ts          The light theme's syntax colors (tested: AA on the code background)
│   ├── shiki-synthwave.ts      Which bundled Shiki theme synthwave uses, and its code background (tested: AA as Shiki loads it)
│   ├── tags.ts                 uniqueTags: a snippet's tags without repeats, for the schema and for drawing them (tested)
│   ├── theme.ts                The theme list, their names, and the cookie (tested)
│   ├── sidebar.ts              The collapsed sidebar's cookie, read by the dashboard page (tested), and SIDEBAR_FITS, the width at which the sidebar sits beside the cards
│   ├── shortcuts.ts            Which key press is which shortcut, when typing or a dialog blocks it, and ⌘ or Ctrl (tested)
│   ├── things-to-try.ts        The demo checklist's items and its cookie: read, tick, close, write (tested)
│   ├── theme-tokens.ts         The default theme's colors for the generated images (tested: match globals.css, WCAG AA in every theme, no palette classes)
│   ├── token-last-used.ts      Whether an MCP request should record its token's or app's use: never used, or over an hour ago (tested)
│   ├── token-stops.ts          tokenStopsAt and tokenHasStopped: when a personal token stops, 90 days after its last use, for sign-in and the Connect page (tested)
│   ├── token-store.ts          Database side of api-tokens.ts, including the last-used write (tested against Postgres)
│   ├── toasts.ts               Toast queue: limit, duplicates (never merging one with a button), how long each stays (tested); TOAST_ROOM and TOAST_ROOM_EDGE, the room phone dialogs and the edit form leave for toasts
│   ├── trash.ts                Recently deleted's 30 days, its limit, and a card's countdown (tested)
│   ├── unavailable-button.ts   Props for a busy or unavailable button: aria-disabled, and a click stopped on its way down (tested)
│   └── prisma.ts               Prisma client singleton
└── types/next-auth.d.ts        Adds user.id and user.isGuest to the Session type, and guestExpiresAt to the adapter's user
vitest.config.mts               npm test: the *.test.ts files next to the code
vitest.db.config.mts            npm run test:db: *.db.test.ts against a local snippr_test
```

## Deployment and environments

| Environment | Where | Deploys from | Database |
| --- | --- | --- | --- |
| Production | snippr.dev | `main` | Supabase project `Snippr` |
| Local | `localhost:3000` | your machine | Postgres 17 in Docker (`docker-compose.yml`) |
| CI | GitHub Actions | nothing; runs on every push | Postgres 17 service container, empty every run |

Production, CI, and local development all run Node 24. The version is written once, in `package.json`'s `engines` field, and Vercel, CI's `setup-node`, and the fnm version manager all read it from there ([0064](./adr/0064-run-on-node-24-named-once-in-package-json-engines.md)).

Secrets live in Vercel environment variables, marked Sensitive, and in a local `.env` that is never committed. `.env.example` lists every required variable. See [DEVELOPMENT.md](./DEVELOPMENT.md).

Every response carries the headers in `src/lib/security-headers.ts`: no site may frame Snippr, no content sniffing, a referrer policy, and a permissions policy. Vercel adds `Strict-Transport-Security`. There's no full Content Security Policy, only `frame-ancestors`; [0031](./adr/0031-send-security-headers-without-a-full-csp.md) explains why.

Every push runs `.github/workflows/ci.yml`. Vercel builds at the same time, and its Deployment Checks hold a production build until the test jobs pass ([0020](./adr/0020-ci-on-github-actions-gating-production-deploys.md)). That's a Vercel dashboard setting, so the repo can't show it's on. It holds the code, not a migration, which runs during the build, so commits with a migration go to a branch first ([0038](./adr/0038-push-commits-with-a-migration-to-a-branch-first.md)). A third job audits the production dependencies and doesn't hold anything up ([0026](./adr/0026-audit-production-dependencies-in-ci.md)). If a push never starts a run, `gh workflow run ci.yml` starts one by hand.

Production's `DATABASE_URL` lives only in Vercel. Production builds use it to apply pending migrations before `next build`; preview and local builds skip that step ([0016](./adr/0016-apply-migrations-in-the-production-build.md)). The npm scripts that connect (`dev`, `start`, `db:migrate`, `db:studio`) run `scripts/check-db.mjs` first, which refuses any database that isn't on this machine unless `ALLOW_REMOTE_DB=1` is set in the shell ([0015](./adr/0015-local-postgres-in-docker-for-development.md)).

## Known limitations

Code audits are in `docs/audits/`: five in October 2026, one on 2026-11-18 before the 1.3 tag, one on 2026-12-01 after 1.7, one on 2026-12-10 of the OAuth server 1.9 added, and one on 2026-12-26 after 1.11. Their findings are tracked in the [roadmap](./ROADMAP.md), each linked to its audit and, where there is one, its decision record. The same folder holds the 2026-11-12 check of production's linked sign-in accounts, which found nothing wrong. Two known gaps in the tests are left.

**AI runs against a fake Claude in CI, never the real one.** Since 1.7.2, `e2e/palette.spec.ts` takes both AI features all the way through the running app: the browser, the route file, the rate limit, the query that reads the library, the call through `src/lib/ai.ts` and the Anthropic SDK, and the reply on its way back to the page. Only the far end is fake: `scripts/fake-claude.mjs`, a small server that answers the way the Anthropic API does, with answers a test can predict ([0090](./adr/0090-close-1-7-1-and-scope-1-7-2-to-testing-what-isnt-tested.md)). Its first test picks Ask AI with the word "debounce", and the fake answers with the one snippet whose title holds it, so the test checks Debounce's card is there and Retry with backoff's isn't. Its second presses ✦ Generate in the edit form, and checks the fake's sentence fills the description, then shows on the card after Save. Its third holds the answer back in the browser, types in the description box and presses Save while it waits, and checks that neither does anything until the answer, or a failure, is in. What this can't catch is the real API changing under the fake: a field the SDK starts to need that the fake doesn't send, or a reply the real Claude words differently. `scripts/fake-claude.test.ts` checks the fake against the app's own prompt builders, and `npm run readme-images` still calls the real Claude, but by hand and not in CI.

**Real sign-in isn't tested end to end.** The specs make a member the way NextAuth would leave one after OAuth (a user row and a session row) and set the session cookie, so they never go through GitHub or Google. That needs test accounts on both, which are Ryan's to make. It's parked on the [roadmap](./ROADMAP.md).

Demo guests also write anonymously to the production database, bounded by the per-IP limit, the snippet and folder caps, and the field limits.
