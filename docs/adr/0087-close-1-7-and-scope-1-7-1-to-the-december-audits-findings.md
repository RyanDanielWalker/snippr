# 0087. Close 1.7 and scope 1.7.1 to the December audit's findings

- **Status:** Accepted
- **Date:** 2026-12-01
- **Related:** `docs/ROADMAP.md`, [the 2026-12-01 audit](../audits/2026-12-01.md), [0084](./0084-close-1-6-scope-1-6-1-to-rough-edges-then-1-7-to-a-command-palette.md), [0068](./0068-audit-the-code-before-tagging-1-3.md), [0082](./0082-keep-keyboard-focus-when-a-button-is-busy-or-its-item-leaves.md)

## In plain English

1.7 is finished. The next milestone is 1.7.1, a patch release that fixes the seven small things the 2026-12-01 code audit found. It adds no features. It also asks Ryan to run the audit's quiz, which has never been run, and ends with a release like every milestone since 1.1.

## Context

1.7 was tagged `v1.7` on `078abd2` on 2026-12-01, and its GitHub Release went up after CI passed and Vercel deployed. No milestone was scoped after it, so `/next` had nothing to pick.

A *milestone* is a named set of work with a finish line. `/next` picks work only from the current one ([0040](./0040-close-1-0-and-scope-1-1-to-two-demo-items.md)).

The same day, a code audit covered everything since 1.3: the trash's Empty and Undo, the accessibility work, the themes, the Format button, the focus handling, and the command palette. Every check passed and nothing was high severity. It found seven small things, and they went to Parked, because no milestone was open.

The audit also noticed a pattern. Five releases with features shipped in two weeks, and the audit's quiz had never run. The quiz is the part of `/audit` where Ryan answers the questions an engineer would ask about the code. The roadmap's goal has three parts: someone clicks the link, reads the code, and asks how it works. Nothing had tested the third.

## Options considered

The audit offered three, under "Direction":

1. **Fix the seven findings, run the quiz, and add no features.** About two hours of work. Clears everything known before anything new starts. Costs nothing a visitor would notice, and adds nothing a visitor would notice either.
2. **Test AI search end to end.** Medium. AI search is the feature the README leads with, and its server side has no browser test. It needs a way to put a fake Claude in the end-to-end build.
3. **OAuth for MCP clients.** Large. The only Parked item a visitor would notice, but it adds a second sign-in system to build and explain.

Claude recommended option 1, then option 2. Ryan replied: "yeah I want to make the next item in the roadmap 'address the audit findings' or whatever you recommend".

## Decision

**1.7.1 now: the seven findings, the quiz, and a release.** Options 2 and 3 stay in Parked. Nothing is scoped after 1.7.1 yet.

Ryan chose addressing the audit's findings. The rest is Claude's recommendation, which his "or whatever you recommend" allowed: the name 1.7.1, the order, the quiz as an item, and the release. Any of them comes off if he says so.

A *patch* version is the last of the three numbers in a version like `1.7.1`. It goes up when things are fixed and nothing is added ("Releasing a version" in `docs/DEVELOPMENT.md`). Every item here is a fix, so this is a patch, like 1.6.1.

### What's in 1.7.1, in the order `/next` will pick it up

Smallest first, so the early items are quick and the ones that need thought come last.

- **The review date in `ARCHITECTURE.md`, and a step in `/next` that keeps it current** (finding 1). Three audits in a row found this date stale. Fixing the date alone has not held twice, so this time the `/next` skill gets a line telling it to update the date when it changes the doc.
- **The "Known limitations" line on AI search** (finding 2). It says no test drives AI search through the browser. One does now.
- **Repeated tags** (finding 5). Dropped where input is checked, so the form and the MCP tool both get it.
- **Enter while text is being composed** (finding 4). The search box and the folder name fields ignore it, as the palette already does.
- **The phone drawer staying open** when the folder deleted in it was the open one (finding 6).
- **Keyboard focus after a toast is dismissed** (finding 3). Where focus should go is Ryan's choice when `/next` reaches it: back to where it was before the toast, or to the next toast.
- **One press-twice-to-confirm instead of four** (finding 7). Last of the fixes because it's the largest and touches four working buttons.
- **The quiz.** Ryan runs `/audit quiz` in a fresh session. `/next` can't do this one, so it stops there and says so.
- **The release.** Move the version to `1.7.1`, tag it, and publish a GitHub Release.

### What stays out

The audit's "Worth knowing" notes and the items it carried from 2026-11-18 stay where they are. Examples: the three GET routes nothing calls, and the MCP tool that takes a folder id with no way to list folders. The audit judged that none needs a fix.

## Consequences

- **Good:** Everything the audit found is fixed before a new feature can pile on top of it.
- **Good:** The review date gets a fix for its cause, not only its symptom.
- **Good:** The quiz gets a place on the roadmap, so it can't keep being skipped without anyone deciding to skip it.
- **Good:** No migration is expected, so these commits can go straight to `main`.
- **Bad:** A visitor sees nothing new from this release. The fixes reach keyboard users, people who type with an IME, and people who read the docs.
- **Bad:** The audit did not read every file ("What was read" in the report), so 1.7.1 fixes what was found, not everything there may be.
- **Bad:** The quiz item depends on Ryan's time, so it can hold the release up.
- **Follow-ups:** Scope the milestone after 1.7.1 when it closes. Testing AI search end to end is the audit's suggestion for it.
