# 0086. A command palette and four keyboard shortcuts, built on our own hooks

- **Status:** Accepted
- **Date:** 2026-12-01
- **Related:** `src/components/CommandPalette.tsx`, `src/components/ShortcutsDialog.tsx`, `src/components/useShortcuts.ts`, `src/lib/command-palette.ts`, `src/lib/shortcuts.ts`, `e2e/palette.spec.ts`, [0084](./0084-close-1-6-scope-1-6-1-to-rough-edges-then-1-7-to-a-command-palette.md), [0078](./0078-a-light-theme-and-a-theme-menu-in-the-header.md), [0071](./0071-close-1-4-and-scope-1-5-to-accessibility.md), [0083](./0083-one-helper-for-unavailable-buttons-a-lint-rule-and-a-safari-check.md)

## In plain English

On the dashboard, ⌘K (Ctrl+K on Windows and Linux) opens a box near the top of the screen. You type a few letters and it lists what matches: your snippets, your folders, and things to do, like making a snippet or switching theme. Enter goes to the highlighted one. The last row runs an AI search with whatever you typed. Three more keys work when you aren't typing in a box: `/` jumps to the search box, `N` makes a new snippet, and `?` lists every shortcut. A "Jump to ⌘K" button in the header opens the box too, on screens 640px wide or more. All of it is hand-built on the hooks the menus and dialogs already share. Nothing new was installed.

## Some terms

- A **command palette** is a search box for an app's own contents and actions. You've likely met one in VS Code (⌘⇧P), Slack, or Linear (⌘K). It saves hunting through menus: "theme" typed into Snippr's palette lists the four themes, and Enter switches.
- A **keyboard shortcut** here is a key that does something on its own, with no button focused. `N` opening a new snippet form is one.
- A **combobox** is ARIA's name for a text box that controls a list of suggestions. ARIA is the set of HTML attributes that tell a screen reader what a custom control is. The important part of the pattern is that focus *stays in the text box* while you move through the list. The arrow keys move a highlight instead, and the text box's `aria-activedescendant` attribute names the highlighted row, so a screen reader reads it out. That's why you can type "deb", press Down, and keep typing.
- A **user agent** is the line of text a browser sends to say what it is, like `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ...`. Snippr reads it in the browser to decide whether the palette's key is ⌘ or Ctrl.

## Context

[0084](./0084-close-1-6-scope-1-6-1-to-rough-edges-then-1-7-to-a-command-palette.md) made a command palette and keyboard shortcuts milestone 1.7, and left four choices for when `/next` reached it: what the palette can do, which shortcuts, how it looks, and whether to add a dependency or build it.

What existed already:

- `useDialogFocus` moves focus into a dialog, makes the page behind it inert, and puts focus back when it closes. The preview, the snippet form, and the phone folder drawer use it.
- `useDisclosureMenu` runs Move, Theme, and a folder's `⋯` menu: arrow keys, Escape, and clicks that don't move focus, which Safari needed ([0083](./0083-one-helper-for-unavailable-buttons-a-lint-rule-and-a-safari-check.md)).
- No global keyboard shortcuts at all. Every key listener was on a dialog, for Escape.
- Each `SnippetCard` kept its own preview open or shut in its own state. So nothing outside a card could open its preview.

On 2026-12-01 Claude asked the four questions with options and a recommendation for three of them. Ryan picked "Build it (Recommended)" for the first. For the rest he replied: "I don't have an opinion here, do what you suggest". So the other three choices below are Claude's recommendations. The question on what the palette could do had no option marked as recommended, since it was a pick-any list. Claude chose all four kinds of row, for the reasons under that choice.

## Options and decision

### Build it, or add a library

1. **Build it on our own hooks.** Chosen. A new component and two small modules of pure functions in `src/lib`. Cost: writing the combobox pattern ourselves and checking it in Chromium, WebKit, and Firefox, which the e2e suite already does for every spec. It matches how Move, Theme, and the folder menu were done, and the palette's dialog is one more `useDialogFocus` dialog, so focus and the inert page behave the same as everywhere else.
2. **`cmdk`.** The small, unstyled palette library most React apps use. It does the filtering, the arrow keys, and the ARIA. Cost: a dependency to keep current, Radix's dialog packages with it, and a second way of trapping focus beside `useDialogFocus`.
3. **`kbar`.** Heavier, with nested actions and its own animations. Cost: more code shipped, more of its styling to override in four themes, and the same upkeep.

### What the palette can do

Four kinds of row, under a heading each. Claude chose all four because each one is something a person reaches for the mouse to do today, and three of them are cheap.

- **Snippets.** Type part of a title, and Enter opens its preview. The row's faint text says where it lives: its folder, Unorganized, or Archived. A snippet's language and tags match too, so "sql" finds SQL snippets. Snippets in Recently deleted aren't listed: they can't be opened for anything but Restore, and that view is one row away in the Folders group. This is the one that needed real work, described under "Opening a snippet" below.
- **Folders.** All snippets, Unorganized, each folder, Archive, and Recently deleted, following the sidebar: a view only shows when its sidebar row would. Enter does what clicking the row does.
- **Actions.** New snippet, Search snippets, one row per theme ("Theme: Light"), Keyboard shortcuts, Connect an AI tool (members only, like the header link), and Sign out (or Leave demo). Rows with a key say it: N, /, ?. The current theme says "Current". When the library is full, New snippet stays listed and says "Library full" instead of vanishing, so the palette doesn't look like it lost a command.
- **Ask AI.** Once anything is typed, the last row is always `Ask AI: "what you typed"`. It turns AI search on, puts the words in the search box, and runs the search, exactly as if you'd typed them there and pressed Enter. It costs one call against the AI limit, the same as that would, and only when picked. It's there even when nothing else matches, since that's when it helps most.

**How matches are ranked** (`matchScore` in `src/lib/command-palette.ts`). Case and extra spaces are ignored. Lower is better:

0. The label starts with what you typed: "deb" for Debounce.
1. A word in the label starts with it: "fetch" for "Retry a fetch".
2. The label has it anywhere: "bounce" for Debounce.
3. One of its extra words starts with it: "py" for a Python snippet, "dark" for a theme row.

The groups always come in the same order (Snippets, Folders, Actions, Ask AI), and the ranking only orders rows inside a group. A list whose groups jumped around as you typed would be harder to scan. With nothing typed, everything is listed in that order and the list scrolls.

Fuzzy matching, where "dbnc" finds Debounce, was left out. Libraries hold 50 snippets at most, and the four rules above are easy to predict and to test.

### Which shortcuts

1. **A small set: ⌘K, /, N, ?.** Chosen. One for the palette, one each for the two things people do most (search and make a snippet), and one to list them. Each is tested end to end.
2. **⌘K only.** Least to build, but no quick key for search or a new snippet.
3. **A larger set.** The small set plus J and K between cards, E and C on the focused card, and G-then-letter for folders. Faster for heavy users, much more to test, and it overlaps with Tab and the Enter and Space keys cards already use ([0072](./0072-snippet-cards-are-articles-opened-by-a-title-button.md)).

The rules (`shortcutFor` in `src/lib/shortcuts.ts`):

- **⌘K on a Mac, iPhone, or iPad; Ctrl+K anywhere else.** Not both on a Mac: there, Ctrl+K in a text box deletes to the end of the line, and taking it would break that. It works while typing, search box included, since it never types anything. Pressing it in the palette closes it.
- **`/`, `N`, and `?` only when you aren't typing** in a text box, text area, list, or editable text. So "n" in a title is still an n. They're judged by the character, not the key, because many keyboards need Shift for `?`, and a German one needs Shift+7 for `/`. Shift+N doesn't count, and Caps Lock's N does.
- **None of them work while a dialog is open.** The preview, the forms, the folder drawer, the palette, and the shortcut list all mark themselves `aria-modal="true"`, and the listener checks for one. A dialog owns the keyboard while it's up.
- **A held key and a half-typed character don't count.** A held N would otherwise open the form, and an IME (the input method for typing Japanese or Chinese, where several keys build one character) sends key presses before the character is done.

`N` with a full library shows the cap message as a toast, since there's no button in front of you to say so.

### How it looks and where it's found

1. **A "Jump to ⌘K" button in the header, from 640px wide.** Chosen. It sits before Theme and shows the key, read from the user agent: "⌘K" on Apple devices, "Ctrl K" elsewhere. Phones get no button: they have no ⌘ or Ctrl key, and a member's header there already wraps to two rows ([0078](./0078-a-light-theme-and-a-theme-menu-in-the-header.md)). The palette works on a phone if it's opened, it just isn't offered.
2. **The button at every width.** Most discoverable. Costs room in a phone header that already wraps, and a phone check in every theme.
3. **No button.** Cleanest header, but a visitor who doesn't know to press ⌘K never finds it.

The palette itself is a panel 36rem wide, 12% of the way down the screen, on the dimmed backdrop the other dialogs use: the text box, then the rows under their headings, then a line saying "↑ ↓ to move, Enter to go, Esc to close" (hidden on a phone). It's drawn with the theme tokens, so it follows all four themes with no theme-specific CSS. The highlighted row gets the hover background and a 3px accent bar on its left edge. The background alone was too faint to find in 8-bit and light.

The shortcut list is a small dialog with a row per key, opened with `?` or from the palette's Keyboard shortcuts row.

## How it works

### The palette's keyboard

Focus stays in the text box. Up and Down move the highlight and wrap at the ends, like the menus. Enter runs the highlighted row, Escape or a click outside closes, and a click on a row runs it. The list cancels `mousedown`'s default so a click doesn't take focus out of the text box, the same trick `useDisclosureMenu` uses for Safari. Moving the mouse over a row highlights it, but a row scrolling under a still pointer doesn't, so the arrow keys don't fight the mouse.

Typing puts the highlight back on the first row, which is the best match.

### Opening a snippet

A preview opens from its card, and a card is only on screen in a view that shows it. So `SnippetCard` no longer decides on its own whether its preview is open. `DashboardClient` keeps one `previewId`, and each card gets `previewOpen` and `onPreviewChange` props. A click on a card still opens its preview the same way, through `onPreviewChange(true)`.

When the palette opens a snippet that isn't on screen, the dashboard first goes to where it lives (`viewForSnippet`: Archive, its folder, or Unorganized) and clears the search box, which might hide it. Then it sets `previewId`. Both happen in one render, so the card and its preview appear together. For example, in Backend, opening Debounce from the palette switches to Frontend with Debounce's preview open.

A preview whose card leaves the view now closes with it, so it can't come back on its own when the card does. Before, the card unmounted and took its state with it, which had the same effect.

### Focus after a command

The palette closes before its command runs, and closing gives focus back to whatever had it before (`useDialogFocus`). Commands that open a dialog (a preview, the form, the shortcut list) are fine with that: the new dialog takes focus in its own effect, which React runs after the palette's cleanup. But Search snippets and Ask AI want focus in the search box, and a plain `.focus()` call in the command would be undone by the palette's cleanup a moment later. So they bump a counter in state, and an effect in `DashboardClient` focuses the search box when it changes. That effect also runs after the palette's cleanup, so the search box gets the last word.

## Consequences

- **Good:** Opening any snippet, switching folders or themes, and starting an AI search all work without the mouse, in a few keys.
- **Good:** No new dependency. The palette is one more dialog on `useDialogFocus`, and its rules are pure functions with 26 unit tests.
- **Good:** `e2e/palette.spec.ts` drives every kind of row and every shortcut, and passes in Chromium, WebKit, and Firefox. It signs in a member rather than starting a demo, because a run already starts four of the five demos one address gets an hour.
- **Bad:** ⌘K and `/` take keys the browser has its own uses for. On Windows and Linux, Ctrl+K normally jumps to the browser's search bar, and in Firefox `/` opens quick find. On the dashboard Snippr takes both, as GitHub, Slack, and Linear do. Everywhere else in the browser they still work.
- **Bad:** Phones have no visible way in. A phone is the place a palette helps least, and the drawer and search box already cover folders and search there.
- **Bad:** Not tried with a real screen reader. The combobox attributes are checked in tests, but whether VoiceOver and NVDA read the highlighted row out as the arrows move hasn't been listened to.
- **Bad:** The palette is on the dashboard only, not the landing page or the Connect page.
- **Follow-ups:** The README says what the palette does. Its screenshots don't show it; the 1.7 release can add one if Ryan wants. Listening to the palette with VoiceOver is on the roadmap under Parked.
