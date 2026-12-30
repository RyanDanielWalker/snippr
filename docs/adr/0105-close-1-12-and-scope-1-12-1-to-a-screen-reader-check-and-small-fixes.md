# 0105. Close 1.12 and scope 1.12.1 to a screen reader check and small fixes

- **Status:** Accepted
- **Date:** 2026-12-30
- **Related:** `docs/ROADMAP.md`, `src/components/CommandPalette.tsx`, `src/components/FolderMenu.tsx`, `src/components/useConfirmPress.ts`, `.github/workflows/ci.yml`, [0026](./0026-audit-production-dependencies-in-ci.md), [0071](./0071-close-1-4-and-scope-1-5-to-accessibility.md), [0086](./0086-a-command-palette-and-four-shortcuts-built-on-our-own-hooks.md), [0089](./0089-one-press-twice-to-confirm-hook-with-no-timer-on-a-folders-delete.md)

**Who decided what.** Ryan picked the milestone on 2026-12-30, from three directions Claude offered with this one recommended: "scope the screen reader check and small fixes". Claude laid out the four decisions below, each with its options and a recommendation, and this record was Proposed until Ryan answered. Ryan took all four the same day: "all as recommended".

## In plain English

A *screen reader* is software that reads the page out loud, for someone who can't see it. VoiceOver is the one built into every Mac. Snippr's HTML is written for screen readers and tests check it, but the notes on two parts of the app say nobody has ever listened to them. In 1.12.1 someone does. What sounds wrong and is small gets fixed. One leftover question about CI gets settled on the way.

## Context

1.12 shipped on 2026-12-30. It's tagged `v1.12` on `82bed44`, with a [GitHub Release](https://github.com/RyanDanielWalker/snippr/releases/tag/v1.12), and left nothing scoped after it.

Claude offered three directions:

1. **A screen reader check and small fixes.** **Cost:** small, but Ryan has to do the listening. NVDA, a screen reader for Windows, needs a Windows machine.
2. **Semantic search with embeddings.** **Cost:** large. It needs a new provider and probably a migration, and with 50 snippets to an account few people would notice.
3. **Stop adding features for now.** **Cost:** Parked waits.

Claude recommended option 1, because it's the only one that could turn up something already broken for a visitor. Ryan picked it.

### What the tests can't tell us

A test can check that a button has the right name, and that the browser works out the right description for it. It can't check what a screen reader *says*, or when. That's up to the screen reader, and they differ most when something changes while you're already on it.

Read in the code on 2026-12-30, these are the places that depend on it:

- **The command palette.** Focus stays in the text box while the arrow keys move a highlight. The box's `aria-activedescendant` attribute names the highlighted row, and the screen reader is meant to read that row out. For example, press Down and hear "Debounce". [0086](./0086-a-command-palette-and-four-shortcuts-built-on-our-own-hooks.md) recorded that this hadn't been listened to.
- **A folder's Delete.** The first press turns "Delete" into "Confirm delete" and adds a note as the button's description, "Its 3 snippets move to Unorganized." Focus is on the button the whole time.
- **Every other button that asks twice.** Delete forever, Empty, Revoke, and Disconnect change their words the same way ([0089](./0089-one-press-twice-to-confirm-hook-with-no-timer-on-a-folders-delete.md)). This wasn't on the roadmap; Claude noticed it while writing this. If the change isn't read out, someone presses Revoke and hears nothing. These four also go back after 3 seconds (`CONFIRM_MS` in `src/lib/confirm-press.ts`), and it may take about that long to hear the new words and press again. The folder's Delete has no timer.
- **Copy.** It turns into "✓ Copied" on a card, and nothing else on the page says so.

None of these is known to be broken.

### CI and the full audit

CI runs `npm audit --omit=dev`, which checks only the packages that ship to production ([0026](./0026-audit-production-dependencies-in-ci.md)). Whether it should check development tools too has been in Parked. GitHub's Dependabot already does: it has raised 15 alerts since 2026-11-06, and 4 of them were for development tools (`minimatch` three times, `semver` once). The latest was raised on the morning of 1.12's release, before the push. So it was found in time, and nobody had looked. Since then the release steps in `docs/DEVELOPMENT.md` include a full `npm audit` by hand.

## Decisions inside the milestone

Claude recommended one option in each. Ryan took all four as recommended on 2026-12-30.

### 1. What to listen to

1. **The two checks that were in Parked:** the palette and a folder's Delete. **Cost:** the other buttons that change their words stay unheard, though the same question applies to them.
2. **Those, and every button that changes its words while you're on it:** Delete forever, Empty, Revoke, Disconnect, and Copy. **Cost:** a longer list for Ryan.
3. **The whole app, start to finish.** The only one that finds surprises somewhere else, like the sign-in page. **Cost:** much longer, and hard to do well for someone who doesn't use a screen reader every day.

**Picked: option 2, as recommended.** It's one question asked in every place it comes up. If the answer is bad, one fix probably covers all of them.

### 2. Which screen readers

1. **VoiceOver on the Mac, in Safari and in Chrome.** Nothing to install. Both browsers, because the roadmap's note says Safari has been the less reliable one with `aria-activedescendant`. **Cost:** NVDA users' experience stays unknown, and that stays in Parked.
2. **That, and NVDA on Windows.** NVDA is free. **Cost:** Ryan needs a Windows machine, real or virtual, that can open the site.
3. **That, and VoiceOver on an iPhone.** **Cost:** another round of listening. The palette opens with a keyboard shortcut or the header's button, so only part of the list applies there.

**Picked: option 1, as recommended.** If Ryan can borrow a Windows machine, option 2 is worth more than option 3.

### 3. What to do with what it finds

1. **Fix everything it finds here.** **Cost:** the size isn't known, and one awkward finding could hold the rest.
2. **Fix anything that leaves you not knowing what a press just did or is about to do, whatever its size, and anything small.** The rest goes to Parked. For example, silence after pressing Revoke comes in however long it takes. A row that reads its folder before its title goes to Parked if it isn't quick to change. **Cost:** some rough edges wait.
3. **Write it all down and fix it in a later release.** **Cost:** known problems stay live, in a release made to find them.

**Picked: option 2, as recommended.** It's the kind of rule 1.11.1 used for its audit ([0103](./0103-close-1-11-and-scope-1-11-1-to-an-audit-and-small-fixes.md), decision 1).

### 4. Whether CI should run the full `npm audit`

1. **No. Leave it to Dependabot and the release steps,** and take the question off the roadmap. **Cost:** between releases, an alert in a development tool waits until someone opens GitHub's Security tab or reads the message a push prints.
2. **Yes, and it turns the run red.** Impossible to miss. **Cost:** an alert with no fix yet turns every run red until there is one. `minimatch` did that from 2026-10-30 to 2026-11-18. A red run that means nothing teaches you to ignore red runs, and it makes the branch check for a migration harder to read ([0038](./0038-push-commits-with-a-migration-to-a-branch-first.md)).
3. **Yes, but only as a note on the run,** which stays green. **Cost:** you'd have to open the run to see it, so it's as easy to miss as the alert already is.

**Picked: option 1, as recommended.** CI would report what Dependabot already reports. The gap was that nobody looked before a release, and the new release step covers that.

## How it fits together

The details here that no decision covers are Claude's choices, and change if Ryan says so.

- **Claude writes the steps, Ryan listens.** The steps say how to turn VoiceOver on and off, what to press, and what should be heard, on snippr.dev. For each one Ryan writes down what was said, or that nothing was.
- **The demo covers most of it.** The palette, a folder's Delete, Delete forever, Empty, and Copy all work there without an account. Revoke and Disconnect need Ryan's own, with a token made for the test. They share one component, so one of them is enough.
- **A likely fix is a live region,** an element whose text is read out whenever it changes. Toasts already use one (`src/components/Toaster.tsx`). It isn't built unless the listening shows a need, because where VoiceOver already reads the change, a live region would make it say it twice.
- **A fix is listened to again before the release.** Tests can't confirm this kind.
- **The results go in `docs/ARCHITECTURE.md`,** good or bad, in place of the sentences that say nobody has listened. They name the versions of macOS and of each browser, since this can change with an update.
- **The version is 1.12.1,** because everything here is a fix. If nothing needs fixing, there's no release: a version number says that something people use has changed, and nothing would have.

## Consequences

- **Good:** the docs stop saying "nobody has heard this", one way or the other.
- **Good:** no migration is expected, so the commits can most likely go straight to `main`.
- **Bad:** one person who doesn't use a screen reader every day isn't the same as someone who does. This finds silence and wrong words, not whether the app is pleasant to use by ear.
- **Bad:** the size isn't known until the listening is done. Decision 3 limits that.
- **Not known yet:** all of what VoiceOver says. That's what the milestone is for.
