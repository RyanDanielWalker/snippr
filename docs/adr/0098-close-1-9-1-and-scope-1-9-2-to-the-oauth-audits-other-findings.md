# 0098. Close 1.9.1 and scope 1.9.2 to the OAuth audit's other findings

- **Status:** Accepted
- **Date:** 2026-12-10
- **Related:** `docs/ROADMAP.md`, [the 2026-12-10 audit](../audits/2026-12-10.md), [0097](./0097-close-1-9-and-scope-1-9-1-to-an-audit-of-the-oauth-server.md), [0087](./0087-close-1-7-and-scope-1-7-1-to-the-december-audits-findings.md), [0089](./0089-one-press-twice-to-confirm-hook-with-no-timer-on-a-folders-delete.md)

**Who decided what.** Ryan made two picks on 2026-12-10, each from options Claude offered with a recommendation. First, close 1.9.1 with no release. Second, make the next milestone the four findings the audit put in Parked. The choices under "Decisions inside the milestone" are Claude's, made so `/next` can start without questions. Any of them changes if Ryan says so.

## In plain English

1.9.1 was an audit of the OAuth server. It found nothing to fix there, so it closed without a release, and the saved audit is its result. The next milestone, 1.9.2, fixes the four small things the audit found elsewhere. One is a screen reader gap that three audits in a row have found. When they're done, 1.9.2 is released as a patch.

## Context

The [2026-12-10 audit](../audits/2026-12-10.md) read the OAuth code line by line and found nothing in it to fix. It found five small things elsewhere. Under 0097's rule, none belonged in 1.9.1, since none was in the OAuth code or high severity. Ryan moved finding 1, a README line, under 1.9.1 anyway, and it was fixed. The other four went to Parked:

- **Finding 2.** When a folder's Delete is armed, the menu shows how many snippets will move to Unorganized. A screen reader hears only "Confirm delete" (`src/components/FolderMenu.tsx:100-104`). The [2026-11-18](../audits/2026-11-18.md), [2026-12-01](../audits/2026-12-01.md), and 2026-12-10 audits all found it.
- **Finding 3.** `GET /api/snippets`, `GET /api/folders`, and `GET /api/tokens` answer requests, but nothing calls them. The pages read from the stores directly. `/api/connections` has no GET for that very reason, so the two routes on the Connect page now disagree side by side.
- **Finding 4.** `src/lib/confirm-press.ts` lists the buttons that press twice to confirm in its comments, and leaves out Disconnect, which 1.9 added.
- **Finding 5.** With every snippet deleted, the dashboard says "Your library is empty" and suggests starting over (`src/lib/empty-state.ts:71-76`). Meanwhile Recently deleted holds them all.

Since `v1.9`, only docs have changed. So 1.9.1 had nothing to release, and Ryan confirmed that twice.

After 1.9.1, nothing was scoped. Claude offered three directions:

1. **Clear the audit's four findings.** **Cost:** about an afternoon. A visitor barely sees it, but no known defect is left open.
2. **A read-only OAuth connection.** **Cost:** medium. It needs two scopes, a check on each MCP tool, a `403 insufficient_scope` path, and a choice on the consent page.
3. **Semantic search with pgvector.** **Cost:** large. It needs an embedding provider (a new account, a key, and a dependency), a migration, and a backfill. With the 50-snippet cap, a visitor would notice little.

Claude recommended option 1. It fixes a screen reader gap three audits have carried, and it starts the next big piece from a clean list. Ryan picked it.

## Decision

**1.9.1 closes with no release.** The saved audit is its result, as 0097, decision 4, said it would be.

**1.9.2 fixes findings 2 to 5, then releases.** Semantic search and the read-only connection stay in Parked.

## Decisions inside the milestone

### 1. The name: 1.9.2, not 1.9.1

The version `1.9.1` was never used, since 1.9.1 had no release. So this release could take it.

1. **1.9.2.** The roadmap, 0097, and the audit already use "1.9.1" for the audit milestone. If this release were called 1.9.1, someone reading `v1.9.1` would look it up and find a different piece of work. The cost is a version number that never shipped, which is common and harmless.
2. **1.9.1.** No gap in the version numbers. But the milestone name and the version would mean two different things.

**Picked: 1.9.2.** The release notes say that 1.9.1 was an audit with no release, so the gap is explained where a reader would notice it.

### 2. A release, as a patch

Findings 2 and 5 change what a person hears or sees, so the live app changes. That's worth a release, unlike 1.9.1. It's a patch, because it only fixes things ("Releasing a version" in `docs/DEVELOPMENT.md`).

### 3. Drop the three GET routes, with their handlers and tests

A *GET route* is a web address that answers a request to read something. Here, `GET /api/snippets` returns every one of your snippets as JSON. Nothing calls these three. The dashboard and the Connect page are pages rendered on the server, so they read the database directly, and the MCP server has its own tools.

1. **Delete them.** Remove the `GET` export in each route file. Remove `listSnippets` from `src/lib/snippets.ts`, `listFolders` from `src/lib/folders.ts`, and `listTokens` from `src/lib/api-tokens.ts`, with their tests. Then remove any store method that nothing else uses. **Cost:** someone calling these by hand with their own cookie loses them. No known client does, and they're as easy to add back as they were to write.
2. **Keep them and document why.** **Cost:** an engineer reading the code finds handlers nothing uses, with tests for them. They'd also find `/api/connections` deliberately leaving its GET out. Four audits have carried this.

**Picked: option 1.** The ownership and `userId` rules these handlers show are shown just as well by the handlers that stay.

One trap to avoid. `ai-search.ts` has a dependency named `listSnippets` (`src/lib/ai-search.ts:23`), which the search and MCP routes fill with `snippetStore.listActive`. That's a different function with the same name, and it stays.

### 4. The wording when everything is deleted

The empty state already handles "everything is archived" ("Everything's archived. Open Archive in the sidebar to bring a snippet back."). Deleted snippets get the same kind of line, pointing at Recently deleted and saying they're there for 30 days. The exact words are product copy, so they go in the commit for Ryan to read. If snippets are both archived and deleted, the line mentions both, or one line covers both. `/next` decides, with a test for each case.

### What's in 1.9.2, in order

Smallest first. None needs a migration, so every commit can go straight to `main`.

- **Name Disconnect in `confirm-press.ts`'s comments** (finding 4).
- **Tie a folder's armed Delete note to its button** (finding 2), with a test that the button's description holds the note.
- **Point at Recently deleted when everything is deleted** (finding 5).
- **Drop the three GET routes** (finding 3). Then fix the four places `ARCHITECTURE.md` mentions them: `GET /api/snippets` in "Recently deleted", and the code map's "Folder CRUD", "Make, list, and revoke", and "Snippet CRUD".
- **The release.** Move the version to `1.9.2`, tag it `v1.9.2`, and publish a GitHub Release.

## Consequences

- **Good:** every finding from the last four audits that was worth fixing is fixed or has a home on the roadmap. The audits' carried "Worth knowing" notes stay as notes.
- **Good:** a screen reader user hears what deleting a folder will do before confirming.
- **Good:** the API has only routes something calls, so the code shows no dead paths.
- **Bad:** a visitor sees almost nothing new. This is the second fix-only milestone in a row.
- **Bad:** version 1.9.1 never ships, which a careful reader of the tags will notice. The release notes explain it.
- **Follow-ups:** the next milestone is picked when 1.9.2 closes. Semantic search and the read-only OAuth connection are the larger candidates in Parked.
