# 0097. Close 1.9 and scope 1.9.1 to an audit of the OAuth server

- **Status:** Accepted
- **Date:** 2026-12-10
- **Related:** `docs/ROADMAP.md`, `.claude/skills/audit/SKILL.md`, [the 2026-12-01 audit](../audits/2026-12-01.md), [0068](./0068-audit-the-code-before-tagging-1-3.md), [0087](./0087-close-1-7-and-scope-1-7-1-to-the-december-audits-findings.md), [0093](./0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md), [0094](./0094-one-oauth-connection-per-allow.md), [0095](./0095-cap-connected-apps-at-20-and-refuse-at-the-limit.md), [0096](./0096-disconnect-on-a-second-use-only-when-the-rest-checks-out.md)

**Who decided what.** Ryan picked the direction on 2026-12-10, from three that Claude offered with a recommendation: "cool, that sounds good. Don't start the task yet though, just scope it." The choices under "Decisions inside the milestone" are Claude's, made so the audit can start without questions. Any of them changes if Ryan says so before the audit runs.

## In plain English

1.9 is finished. The next milestone reads the code cold, starting with the OAuth server that 1.9 added, and then fixes what that turns up. It's called 1.9.1 because it should only fix things, not add them. If the audit finds nothing that needs fixing before a tag, there's no release, and the saved audit report is the result.

## Context

1.9 shipped on 2026-12-10. It's tagged `v1.9` on `97e7c29`, with a [GitHub Release](https://github.com/RyanDanielWalker/snippr/releases/tag/v1.9). It left nothing scoped after it, so `/next` had nothing to pick.

1.9 made Snippr its own *authorization server*: the part of OAuth that asks you to Allow an app and then hands the app its tokens ([0093](./0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md), decision 1). That's the consent page, the token endpoint, the discovery documents, and Connected apps on the Connect page. It's the most security-sensitive code in the repo. A mistake there could give one person's library to someone else.

Before the release, every MUST in the specs 1.9 relies on was matched to a test ("Checked against the spec" in `docs/ARCHITECTURE.md`). That shows the rules the specs write down are tested. It doesn't show the code is free of bugs no spec mentions. Three examples of that kind: a query that forgets to filter by `userId`, two requests that race each other, and an error path that writes a token to the log. Finding those means reading the code cold, as an outsider would. That's what `/audit` does.

The last code audit ran on 2026-12-01, at `ee3234a`, before any OAuth code existed. Since then there have been 83 commits, and 51 files of code (not counting tests) under `src/`, `scripts/`, and `prisma/` have changed. They cover 1.7.1, 1.7.2, 1.8, and 1.9. Most of the new code is OAuth.

Claude offered three directions:

1. **Audit the code, then fix what it finds.** **Cost:** the milestone's size isn't known until the audit has run. It might find almost nothing. Nothing a visitor sees changes.
2. **Semantic search with embeddings (pgvector).** **Cost:** the largest of the three. It needs a choice of embedding provider, which brings a new account, a new API key in Vercel, and a new dependency. It also needs a migration to turn pgvector on, and a backfill of existing snippets. With the 50-snippet cap, today's search already works, so a visitor would notice little unless the cap also went up ([0013](./0013-snippet-cap-of-50-for-members-and-10-for-guests.md)).
3. **OAuth's loose ends:** a read-only connection, and re-reading a connected app's client document now and then. **Cost:** medium. Neither one is needed until someone besides Ryan uses OAuth, or a second trusted host is added.

Claude recommended option 1, because Snippr's goal is to hold up when someone reads the code, and the OAuth server is the code a careful reader would open first. Ryan agreed.

## Decision

**1.9.1: an audit, then its findings, then a release if anything was fixed.** Semantic search and OAuth's loose ends stay in Parked. Nothing is scoped after 1.9.1 yet.

## Decisions inside the milestone

### 1. The name: 1.9.1, not 1.10

The options called this milestone 1.10. A version number has three parts: major, minor, and patch. The middle one goes up when something is added. The last one, the *patch*, goes up when things are only fixed ("Releasing a version" in `docs/DEVELOPMENT.md`). An audit's findings are fixes, so this is a patch, as 1.7.1 was for the December audit ([0087](./0087-close-1-7-and-scope-1-7-1-to-the-december-audits-findings.md)).

1. **1.9.1.** Says what the release is: 1.9, with fixes.
2. **1.10.** Matches the word used when the direction was picked. It would tell anyone reading the version that something new was added, and nothing is.

**Picked: 1.9.1.** If a finding turns out to need something new, such as a feature a visitor would notice, the name moves up to 1.10 at that point, and the roadmap says why.

### 2. What the audit covers

1. **Everything since the last code audit, with the OAuth server first.** This is what `/audit` does by default: the code changed since `ee3234a`. The roadmap item lists the OAuth files, so they're read first and line by line. If one session can't hold all 51 files, what gets skimmed is the code with less at stake. The December audit said plainly that it hadn't read everything, so this is a real risk.
2. **Only the OAuth server.** Narrower, so it goes deeper. But 1.7.1's fixes, 1.7.2's tests, and 1.8's two features would wait for a later audit, and 1.8 added a migration.

**Picked: option 1.**

The OAuth files, in the order to read them:

- The store and its migration: `src/lib/oauth-store.ts` and `prisma/migrations/20261207173717_oauth_connections/migration.sql`.
- Which apps may ask, and the consent page: `src/lib/oauth-clients.ts`, `src/lib/oauth-authorize.ts`, `src/app/oauth/authorize/page.tsx`, `src/app/actions/answer-oauth-request.ts`, and `src/components/ConsentForm.tsx`.
- Tokens: `src/lib/oauth-tokens.ts` and `src/app/api/oauth/token/route.ts`.
- `/api/mcp` and how it signs a request in: `src/lib/api-tokens.ts`, `src/lib/mcp.ts`, and `src/app/api/mcp/route.ts`.
- Discovery and settings: `src/lib/oauth-server.ts`, `src/lib/oauth-metadata.ts`, and the two routes under `src/app/.well-known/`.
- Connected apps: `src/lib/oauth-connections.ts`, `src/app/api/connections/route.ts`, `src/app/connect/page.tsx`, and `src/components/ConnectClient.tsx`.
- Signing in on the way to the consent page: `src/lib/return-path.ts`, `src/app/login/page.tsx`, and `src/components/LoginButton.tsx`.

### 3. Which findings go under 1.9.1

`/audit` gives each finding a severity, and at its last step it adds findings to the roadmap, under the milestone or under Parked. This rule decides which.

1. **Anything in the OAuth code, or anything high severity anywhere.** This is the rule Ryan picked for 1.3's audit ([0068](./0068-audit-the-code-before-tagging-1-3.md)), with "the code 1.3 added" swapped for the OAuth code. *High severity* keeps 0068's meaning: one user can reach or change another user's data, data can be lost or corrupted, a main flow on the live site breaks, or a secret can leak.
2. **High severity only.** A faster release, but small known problems in the newest and riskiest code would wait in Parked.
3. **Everything the audit finds.** The most thorough. But a finding in code that has been stable for weeks would hold up the release, which is the reason 0068 didn't pick this.

**Picked: option 1.** Everything else goes to Parked, each item saying why. Ryan sees each finding at the audit's last step, before anything is added, and can move any of them.

### 4. When nothing goes under 1.9.1

If no finding meets the rule above, there's nothing to release. The milestone closes without a version bump or a tag, and the saved report is its result. A release with no changes would be a tag pointing at nothing new.

### 5. Re-reading client documents stays in Parked

When the options were offered, Claude said "Read a connected app's client document again later" would fit in naturally. On reflection, it shouldn't come in ahead of the audit. The audit decides this milestone's size, and that item is already written down as a known gap: a SHOULD that Snippr doesn't follow, with its reason. The audit will report it as "on the roadmap". It moves into 1.9.1 only if the audit says it matters now.

### What's in 1.9.1, in order

- **The audit.** Ryan runs it in a fresh session: `/clear`, then `/audit`. Only Ryan can start `/audit`, so `/next` stops here and says so. At its last step, pick both: save the report in `docs/audits/`, and add the findings to the roadmap.
- **The findings.** The audit's last step adds them to the roadmap, under this milestone by decision 3, before the release.
- **The release,** only if something was fixed. Move the version to `1.9.1`, tag it, and publish a GitHub Release.

## Consequences

- **Good:** the riskiest code in the repo is read cold before anything is built on top of it.
- **Good:** every choice the audit would otherwise stop on is made here, so it can start in the next session.
- **Good:** no migration is expected, so these commits can most likely go straight to `main`. A fix that does need one goes to a branch first, as usual ([0038](./0038-push-commits-with-a-migration-to-a-branch-first.md)).
- **Bad:** a visitor sees nothing new.
- **Bad:** the milestone's size is unknown until the audit runs. If it finds a lot, 1.9.1 grows. Decision 3 keeps the growth to the OAuth code and to high-severity findings.
- **Bad:** one session may not read all 51 files line by line. Reading the OAuth code first means a short read costs the least.
- **Follow-ups:** semantic search and OAuth's loose ends stay in Parked. The milestone after 1.9.1 is picked when it closes.
