# 0103. Close 1.11 and scope 1.11.1 to an audit and small fixes

- **Status:** Accepted
- **Date:** 2026-12-26
- **Related:** `docs/ROADMAP.md`, `.claude/skills/audit/SKILL.md`, [the 2026-12-10 audit](../audits/2026-12-10.md), [the 2026-12-01 audit](../audits/2026-12-01.md), [0068](./0068-audit-the-code-before-tagging-1-3.md), [0097](./0097-close-1-9-and-scope-1-9-1-to-an-audit-of-the-oauth-server.md), [0102](./0102-close-1-10-and-scope-1-11-to-read-only-personal-tokens.md)

**Who decided what.** Claude offered three directions on 2026-12-26 and recommended a small polish release. Ryan suggested an audit first: "I think this might be a good time to do an '/audit' because it's been awhile, and then we can just make whatever the audit finds be part of the polish pass as well?" Claude agreed, and proposed the rule for which findings come in (decision 1), what the audit covers (decision 2), and the order (decision 3). Ryan said yes to all of it: "yes this plan sounds good". The version number is the one thing that changed afterwards, and it's Claude's choice (decision 4).

## In plain English

1.11 is finished. The next release is a small one that only fixes things. First an *audit*: Claude reads the code in a fresh session, as if it had never seen it, and reports what's wrong. Then two small fixes that were already waiting, then whatever small things the audit turned up, then the release.

## Context

1.11 shipped on 2026-12-26. It's tagged `v1.11` on `bfa8cd5`, with a [GitHub Release](https://github.com/RyanDanielWalker/snippr/releases/tag/v1.11), and left nothing scoped after it.

The three directions Claude offered:

1. **A small polish release from Parked.** Two fixes, described under "What's in 1.11.1". **Cost:** small, no migration, and not much new to show.
2. **Personal tokens that expire.** A forgotten token would stop working by itself. **Cost:** medium. It needs a migration, and decisions on how long tokens last, who picks, and what an app shows when one runs out.
3. **Semantic search with embeddings.** **Cost:** large. It needs a new provider account, and with the 50-snippet cap few people would notice.

Claude recommended option 1. Ryan added the audit to it.

### Why an audit now

- **The code that decides who may save is new since the last one.** That audit read the repo at `c6c98f3` on 2026-12-10. Since then 1.9.2, 1.10, and 1.11 changed 28 code files, not counting tests. 1.10 and 1.11 are about what an app or a token is allowed to do, which is where a mistake costs the most.
- **The last two audits left files unopened,** and each said so. The last one to read nearly every source file ran on 2026-11-18.

## Decisions inside the milestone

### 1. Which findings go in 1.11.1

`/audit` gives each finding a severity and a fix size. *High severity* keeps the meaning [0068](./0068-audit-the-code-before-tagging-1-3.md) gave it: one user can reach or change another user's data, data can be lost or corrupted, a main flow on the live site breaks, or a secret can leak.

1. **Everything the audit finds.** Ryan's first suggestion, and the simplest rule. **Cost:** one large finding could turn a small release into a long one, and hold the small fixes back with it.
2. **Anything high severity, whatever its size, and any small fix.** Medium and large findings that aren't high severity go to Parked. **Cost:** a medium problem that's real but not urgent waits.
3. **Only findings in the code changed since the last audit, or high severity anywhere.** The rule 1.9.1 used ([0097](./0097-close-1-9-and-scope-1-9-1-to-an-audit-of-the-oauth-server.md), decision 3). **Cost:** a five-minute fix in an older file would wait, in a release made for five-minute fixes.

**Picked: option 2.** For example, a comment that names the wrong function comes in, because it's small. A query that forgets `userId` comes in however long it takes. Reworking how two components share state goes to Parked.

Ryan sees every finding at the audit's last step, before anything is added, and can move any of them either way.

### 2. What the audit covers

1. **What `/audit` does by default:** the code changed since the last code audit. **Cost:** the files the last two audits skipped are skipped a third time, or read only if there's room.
2. **That, plus the files neither of the last two audits opened.** **Cost:** a longer audit. The extra files are about 1,300 lines, and most are short.

**Picked: option 2.** In this order, so that if the session runs short, what's left out is the code with the least at stake:

**First, what a token or an app may do** (1.10 and 1.11), with its tests:

- `src/lib/api-tokens.ts`, `src/lib/mcp.ts`, `src/lib/oauth-server.ts`, and `src/lib/schemas.ts`
- `src/lib/token-store.ts`, `prisma/schema.prisma`, and `prisma/migrations/20261226153418_token_scope/migration.sql`
- `src/lib/oauth-authorize.ts`, `src/lib/oauth-store.ts`, `src/lib/oauth-metadata.ts`, `src/app/oauth/authorize/page.tsx`, `src/app/actions/answer-oauth-request.ts`, and `src/components/ConsentForm.tsx`
- `src/app/connect/page.tsx`, `src/components/ConnectClient.tsx`, and `src/app/api/tokens/route.ts`

**Second, the rest of what changed since `c6c98f3`** (mostly 1.9.2):

- `src/lib/`: `confirm-press.ts`, `empty-state.ts`, `folders.ts`, `library-store.ts`, `snippets.ts`, and `trash.ts`
- `src/components/`: `DashboardClient.tsx`, `FolderMenu.tsx`, and `SnippetCard.tsx`
- `src/app/`: `api/folders/route.ts`, `api/snippets/route.ts`, and `dashboard/page.tsx`

**Third, what the last two audits didn't open:**

- Scripts, first because some of them guard the databases: `db-guard.mjs`, `test-db-guard.mjs`, `e2e-guard.mjs`, `test-db-reset.mjs`, `e2e-db.mjs`, `test-db-worker-check.mjs`, and `fake-claude.mjs`, of which only the header was read
- The 11 migrations before `20261206134310_token_last_used_at`
- `src/lib/`: `ai-results.ts`, `card-keys.ts`, `clipboard.ts`, `contrast.ts`, `folder-delete.ts`, `folder-name-input.ts`, `keyword-search.ts`, `landing-samples.ts`, `latest-only.ts`, `library-types.ts`, `sidebar.ts`, `theme-tokens.ts`, and `things-to-try.ts`
- `src/components/`: `LogoMark.tsx`, `useCopy.ts`, and `useTimeZone.ts`
- `src/app/`: `icon.tsx`, `apple-icon.tsx`, and `opengraph-image.tsx`

The audit skill also asks for a read of every other source file. That still applies, after these.

### 3. The audit comes before the two fixes

1. **The audit first.** It can find something that changes how a fix should be made. **Cost:** two fixes that are ready to build wait for it.
2. **The fixes first.** They ship sooner. **Cost:** the audit then has to read them as well, or they're left for the next one.

**Picked: option 1.** Both fixes have been live for a while and are small.

### 4. The name: 1.11.1, not 1.12

The plan Ryan agreed to called this 1.12. The last part of a version number, the *patch*, goes up when things are only fixed, and the middle part when something is added ("Releasing a version" in `docs/DEVELOPMENT.md`). Everything here is a fix, so it's a patch, as 1.9.1 was when the same thing happened ([0097](./0097-close-1-9-and-scope-1-9-1-to-an-audit-of-the-oauth-server.md), decision 1).

1. **1.11.1.** Says what the release is: 1.11, with fixes.
2. **1.12.** Matches the word in the plan. It would tell anyone reading the version that something new was added.

**Picked: 1.11.1.** If a finding turns out to need something new that a visitor would notice, the name moves up to 1.12 then, and the roadmap says why.

## What's in 1.11.1, in order

1. **The audit.** Ryan runs it in a fresh session: `/clear`, then `/audit`. Only Ryan can start it, so `/next` stops here and says so. At its last step, he picks what to save and what to add.
2. **Say "Folders" instead of "the sidebar" on a phone.** Below 768px the sidebar is a drawer behind a button called Folders, so the messages point at something that isn't on the screen.
3. **Keep saving unticked when an Allow has to be tried again.** If the check behind Allow fails, the page comes back with "Let it save new snippets" ticked again, even if you'd unticked it.
4. **The audit's findings,** added by its last step under decision 1's rule.
5. **The release.** The two fixes mean there's something to release even if the audit finds nothing.

Token expiry and semantic search stay in Parked.

## Consequences

- **Good:** the code that decides who may save gets read cold before more is built on it.
- **Good:** every file will have been opened by an audit since 2026-12-01, if this one gets through its list. Its report says what it didn't reach.
- **Good:** no migration is expected, so the commits can most likely go straight to `main`. A fix that needs one goes to a branch first ([0038](./0038-push-commits-with-a-migration-to-a-branch-first.md)).
- **Bad:** a visitor sees very little that's new.
- **Bad:** the size isn't known until the audit has run. Decision 1 limits that: only a high-severity finding can make it long.
