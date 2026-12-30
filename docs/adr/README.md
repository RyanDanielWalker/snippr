# Architecture Decision Records

An ADR is a document that captures one significant technical decision: what we chose, what we didn't, and what it costs us. The goal is that anyone reading the code (including future me) can find out *why* it looks the way it does without having to guess.

## When to write one

Write an ADR when a decision is:

- **Hard to reverse.** Swapping a database, an auth library, or a hosting platform.
- **Not obvious from the code.** Anything where a reasonable engineer would ask "why didn't you just...?"
- **A trade-off.** If we accepted a known downside to get something else, that belongs on paper.

Don't write one for routine choices (naming, small refactors, picking a utility library nobody will ask about).

## How

1. Copy [`0000-template.md`](./0000-template.md) to the next number: `NNNN-short-kebab-title.md`.
2. Fill it in. Make it thorough, not padded: long enough that someone who wasn't there understands what forced the decision, each option with its real cost, what was picked, and what follows. A new term gets a plain definition and a small example. Link to code, commits, and issues rather than copying them ([0033](./0033-write-docs-to-learn-from-and-leave-nothing-for-ryan.md)).
3. Commit it alongside the change it describes.
4. ADRs are append-only. If a decision changes, write a new ADR and mark the old one `Superseded by NNNN`. Don't rewrite history.

## Statuses

| Status | Meaning |
| --- | --- |
| Proposed | Under discussion, not yet built |
| Accepted | In effect |
| Superseded | Replaced by a later ADR (linked) |
| Deprecated | No longer applies, nothing replaced it |

## Index

| # | Decision | Status |
| --- | --- | --- |
| [0001](./0001-record-architecture-decisions.md) | Record architecture decisions | Accepted |
| [0002](./0002-nextjs-full-stack-on-vercel.md) | Next.js App Router as a full-stack monolith on Vercel | Accepted |
| [0003](./0003-supabase-postgres-with-prisma-5.md) | Supabase Postgres through the session pooler, with Prisma 5 | Accepted |
| [0004](./0004-nextauth-database-sessions-and-account-linking.md) | NextAuth v4 with database sessions and email account linking | Accepted, amended by 0009 and 0010 |
| [0005](./0005-ai-features-as-synchronous-claude-calls.md) | AI features as synchronous Claude calls; search as LLM re-ranking | Accepted, revisit; amended by 0023 |
| [0006](./0006-folders-as-optional-one-to-many.md) | Folders as an optional one-to-many relation with `SET NULL` on delete | Accepted |
| [0007](./0007-dnd-kit-for-drag-and-drop.md) | dnd-kit for drag and drop | Accepted |
| [0008](./0008-ten-snippet-free-tier-cap.md) | Ten-snippet free tier cap | Superseded by 0013 |
| [0009](./0009-require-verified-email-for-new-accounts.md) | Require a verified email when a sign-in account is first attached | Accepted |
| [0010](./0010-store-emails-lowercased.md) | Store and match emails in lowercase | Accepted |
| [0011](./0011-rate-limit-ai-endpoints-in-postgres.md) | Rate-limit the AI endpoints with a fixed-window counter in Postgres | Accepted |
| [0012](./0012-demo-mode-as-expiring-guest-users.md) | Run demo mode as expiring guest users | Accepted |
| [0013](./0013-snippet-cap-of-50-for-members-and-10-for-guests.md) | Cap libraries at 50 snippets for members and 10 for guests, with a 409 | Accepted, race note superseded by 0025 |
| [0014](./0014-validate-request-bodies-with-zod.md) | Validate every request body with zod, with field limits and a folder cap | Accepted |
| [0015](./0015-local-postgres-in-docker-for-development.md) | Develop against a local Postgres in Docker, and refuse remote databases by default | Accepted |
| [0016](./0016-apply-migrations-in-the-production-build.md) | Track schema changes with `prisma migrate`, applied during the production build | Accepted |
| [0017](./0017-one-error-shape-shown-inline.md) | Send every API error as `{ error }` and show it where it happened | Accepted, amended by 0021 |
| [0018](./0018-route-handler-logic-in-lib-with-a-store.md) | Keep Route Handler logic in `src/lib`, with the database passed in as a store | Accepted |
| [0019](./0019-end-to-end-tests-with-playwright-on-their-own-database.md) | Run end-to-end tests with Playwright, on a production build and their own database | Accepted |
| [0020](./0020-ci-on-github-actions-gating-production-deploys.md) | Run CI on GitHub Actions, test the stores against Postgres, and hold deploys until it passes | Accepted; CI's Node 22 is Node 24 since [0064](./0064-run-on-node-24-named-once-in-package-json-engines.md) |
| [0021](./0021-hand-rolled-toasts-for-what-happens-out-of-sight.md) | Use hand-rolled toasts for what happens out of sight, and keep fixable errors inline | Accepted |
| [0022](./0022-highlight-cards-on-the-server.md) | Highlight snippet cards on the server, and keep AI search results as ids | Accepted |
| [0023](./0023-one-ai-module-on-claude-haiku.md) | Call Claude from one module, on Claude Haiku 5.5, with a short timeout | Accepted |
| [0024](./0024-remote-mcp-server-with-personal-access-tokens.md) | Serve MCP over HTTP from the app, and sign clients in with personal access tokens | Accepted |
| [0025](./0025-serialize-snippet-creates-per-user-with-an-advisory-lock.md) | Serialize each user's snippet creates with a Postgres advisory lock | Accepted |
| [0026](./0026-audit-production-dependencies-in-ci.md) | Audit production dependencies in CI, without gating deploys | Accepted |
| [0027](./0027-one-default-identity-and-an-8-bit-theme-on-semantic-tokens.md) | Ship one default identity and one 8-bit theme for 1.0, on semantic CSS-variable tokens | Accepted |
| [0028](./0028-cut-and-keep-as-the-default-identity.md) | Use "cut and keep" as Snippr's default identity | Accepted |
| [0029](./0029-remember-the-theme-in-a-cookie-and-highlight-code-in-both.md) | Remember the theme in a cookie, and highlight code in both themes at once | Accepted; palette and type superseded by [0030](./0030-commit-the-8-bit-theme-to-sweetie-16-and-pixel-ui-text.md) |
| [0030](./0030-commit-the-8-bit-theme-to-sweetie-16-and-pixel-ui-text.md) | Commit the 8-bit theme to Sweetie 16, pixel UI text, and a pixel mark | Accepted |
| [0031](./0031-send-security-headers-without-a-full-csp.md) | Send security headers from next.config.ts, without a full Content Security Policy | Accepted |
| [0032](./0032-generate-readme-images-from-the-app-with-playwright.md) | Generate the README's images from the running app with Playwright | Accepted |
| [0033](./0033-write-docs-to-learn-from-and-leave-nothing-for-ryan.md) | Write docs to be learned from, and leave nothing for Ryan to fill in | Accepted |
| [0034](./0034-block-git-push-and-env-reads-with-permission-rules.md) | Stop Claude from pushing or reading `.env` with permission rules | Accepted; its `Co-Authored-By` line is dropped by [0054](./0054-credit-claude-in-the-readme-not-on-every-commit.md) |
| [0035](./0035-correct-the-record-on-the-2026-11-06-app-sessions.md) | Correct the record on the 2026-11-06 app sessions | Accepted |
| [0036](./0036-generate-the-case-study-on-request-and-keep-it-off-1-0.md) | Generate the case study on request, and keep it off 1.0 | Accepted |
| [0037](./0037-turn-on-row-level-security-with-no-policies.md) | Turn on row-level security, with no policies | Accepted |
| [0038](./0038-push-commits-with-a-migration-to-a-branch-first.md) | Push commits with a migration to a branch first | Accepted |
| [0039](./0039-stop-storing-provider-tokens.md) | Stop storing GitHub and Google tokens | Accepted; the session tokens it left stored raw are hashed since [0061](./0061-store-session-tokens-as-their-sha-256.md) |
| [0040](./0040-close-1-0-and-scope-1-1-to-two-demo-items.md) | Close 1.0, and scope 1.1 to two demo items | Accepted |
| [0041](./0041-give-1-1-a-version-bump-and-a-tag.md) | Give 1.1 a version bump and a tag | Accepted; extended by [0050](./0050-publish-1-1-as-a-github-release-with-notes-kept-in-the-repo.md) |
| [0042](./0042-leave-the-minimatch-alert-open-until-lint-tools-can-take-the-fix.md) | Leave the minimatch alert open until the lint tools can take the fix | Superseded by 0043 |
| [0043](./0043-dismiss-the-minimatch-alert-as-vulnerable-code-not-used.md) | Dismiss the minimatch alert as "vulnerable code not used" | Accepted |
| [0044](./0044-add-a-prompt-language-that-wraps-and-is-described-as-a-prompt.md) | Add a prompt language that wraps and is described as a prompt | Accepted; description wording superseded by [0045](./0045-put-the-saved-prompt-rules-in-the-system-prompt-and-check-the-reply.md) |
| [0045](./0045-put-the-saved-prompt-rules-in-the-system-prompt-and-check-the-reply.md) | Put the saved-prompt rules in the system prompt and check the reply | Accepted; the last paragraph of its system prompt superseded by [0055](./0055-ask-for-a-saved-prompts-goal-not-its-steps.md) |
| [0046](./0046-a-shared-daily-ceiling-on-demo-ai-calls.md) | Put a shared daily ceiling on demo guests' AI calls | Accepted; message wording superseded by [0047](./0047-give-each-address-a-share-of-the-demo-ai-ceiling.md) |
| [0047](./0047-give-each-address-a-share-of-the-demo-ai-ceiling.md) | Give each address a share of the demo's AI ceiling, and say when it's back in hours | Accepted |
| [0048](./0048-log-when-an-address-uses-its-share-before-changing-it.md) | Log when an address uses its share of the demo AI, before changing the share | Accepted |
| [0049](./0049-a-things-to-try-checklist-for-demo-guests-kept-in-a-cookie.md) | A "Things to try" checklist for demo guests, kept in a cookie | Accepted |
| [0050](./0050-publish-1-1-as-a-github-release-with-notes-kept-in-the-repo.md) | Publish 1.1 as a GitHub Release, with notes kept in the repo | Accepted |
| [0051](./0051-close-1-1-and-scope-the-next-milestone-to-three-security-fixes.md) | Close 1.1, and scope the next milestone to three security fixes | Accepted; the milestone it calls 1.2 was renamed 1.1.1 by [0053](./0053-ship-the-security-milestone-as-1-1-1-with-a-tag-and-a-release.md), then 1.2 again by [0057](./0057-ship-the-milestone-as-1-2-now-that-it-has-the-archive.md) |
| [0052](./0052-sign-everyone-out-once-when-session-tokens-are-hashed.md) | Sign everyone out once when session tokens start being hashed | Accepted |
| [0053](./0053-ship-the-security-milestone-as-1-1-1-with-a-tag-and-a-release.md) | Ship the security milestone as 1.1.1, with a tag and a Release | Accepted; the version number superseded by [0057](./0057-ship-the-milestone-as-1-2-now-that-it-has-the-archive.md) |
| [0054](./0054-credit-claude-in-the-readme-not-on-every-commit.md) | Credit Claude in the README, not on every commit | Accepted |
| [0055](./0055-ask-for-a-saved-prompts-goal-not-its-steps.md) | Ask for a saved prompt's goal, not its steps | Accepted |
| [0056](./0056-archive-snippets-with-an-archivedat-column.md) | Archive snippets with an `archivedAt` column | Accepted; where the Archive row sits superseded by [0058](./0058-group-the-archive-with-the-library-and-give-sidebar-rows-icons.md) |
| [0057](./0057-ship-the-milestone-as-1-2-now-that-it-has-the-archive.md) | Ship the milestone as 1.2, now that it has the archive | Accepted |
| [0058](./0058-group-the-archive-with-the-library-and-give-sidebar-rows-icons.md) | Group the Archive with the library, and give sidebar rows icons | Accepted |
| [0059](./0059-collapse-the-sidebar-to-an-icon-rail.md) | Collapse the sidebar to an icon rail | Accepted |
| [0060](./0060-refuse-case-only-duplicate-emails-with-a-unique-index-on-lower-email.md) | Refuse case-only duplicate emails with a unique index on `lower(email)` | Accepted |
| [0061](./0061-store-session-tokens-as-their-sha-256.md) | Store session tokens as their SHA-256 | Accepted |
| [0062](./0062-clear-the-production-audit-before-tagging-1-2.md) | Clear the production audit before tagging 1.2 | Accepted |
| [0063](./0063-close-1-2-and-scope-1-2-1-to-dependency-housekeeping.md) | Close 1.2, and scope 1.2.1 to dependency housekeeping | Accepted |
| [0064](./0064-run-on-node-24-named-once-in-package-json-engines.md) | Run on Node 24, named once in `package.json` `engines` | Accepted |
| [0065](./0065-close-1-2-1-and-scope-1-3-to-finishing-the-archive.md) | Close 1.2.1, and scope 1.3 to finishing the archive | Accepted |
| [0066](./0066-catch-a-lockfile-from-an-older-npm-in-ci-not-before.md) | Catch a lockfile from an older npm in CI, not before | Accepted |
| [0067](./0067-recently-deleted-a-30-day-trash-emptied-when-the-library-loads.md) | Recently deleted: a 30-day trash, emptied when the library loads | Accepted |
| [0068](./0068-audit-the-code-before-tagging-1-3.md) | Audit the code before tagging 1.3 | Accepted |
| [0069](./0069-close-1-3-and-scope-1-4-to-finishing-the-trash.md) | Close 1.3, and scope 1.4 to finishing the trash | Accepted |
| [0070](./0070-one-press-delete-with-undo-and-an-empty-button.md) | One-press delete with Undo, and an Empty button | Accepted |
| [0071](./0071-close-1-4-and-scope-1-5-to-accessibility.md) | Close 1.4, and scope 1.5 to accessibility | Accepted |
| [0072](./0072-snippet-cards-are-articles-opened-by-a-title-button.md) | Snippet cards are articles, opened by a title button | Accepted |
| [0073](./0073-move-a-snippet-from-a-move-menu-not-a-keyboard-drag.md) | Move a snippet from a Move menu, not a keyboard drag | Accepted; focus after a move out of the view superseded by [0082](./0082-keep-keyboard-focus-when-a-button-is-busy-or-its-item-leaves.md) |
| [0074](./0074-leave-room-for-toasts-at-the-bottom-of-phone-dialogs.md) | Leave room for toasts at the bottom of phone dialogs | Accepted |
| [0075](./0075-close-1-5-and-scope-1-6-to-things-a-visitor-sees.md) | Close 1.5, and scope 1.6 to things a visitor sees | Accepted |
| [0076](./0076-add-a-phone-theme-picker-and-a-readme-shot-per-theme-to-1-6.md) | Add a phone theme picker and a README shot per theme to 1.6 | Accepted |
| [0077](./0077-a-sticky-button-bar-on-the-snippet-form.md) | A sticky button bar on the snippet form | Accepted; its parked short-window gap closed in [0085](./0085-leave-room-for-toasts-below-the-snippet-form-on-every-screen.md) |
| [0078](./0078-a-light-theme-and-a-theme-menu-in-the-header.md) | A light theme, and a theme menu in the header | Accepted |
| [0079](./0079-a-synthwave-theme-in-sunset-pink-with-a-neon-glow.md) | A synthwave theme in sunset pink, with a neon glow | Accepted |
| [0080](./0080-a-format-button-with-prettier-and-sql-formatter-loaded-on-first-press.md) | A Format button, with Prettier and sql-formatter loaded on first press | Accepted |
| [0081](./0081-add-keeping-focus-on-generate-to-1-6.md) | Add keeping focus on Generate to 1.6 | Accepted; its follow-up done in [0082](./0082-keep-keyboard-focus-when-a-button-is-busy-or-its-item-leaves.md) |
| [0082](./0082-keep-keyboard-focus-when-a-button-is-busy-or-its-item-leaves.md) | Keep keyboard focus when a button is busy or its item leaves | Accepted; guard test and press checks superseded by [0083](./0083-one-helper-for-unavailable-buttons-a-lint-rule-and-a-safari-check.md) |
| [0083](./0083-one-helper-for-unavailable-buttons-a-lint-rule-and-a-safari-check.md) | One helper for unavailable buttons, a lint rule, and a Safari check | Accepted |
| [0084](./0084-close-1-6-scope-1-6-1-to-rough-edges-then-1-7-to-a-command-palette.md) | Close 1.6, scope 1.6.1 to rough edges people hit, then 1.7 to a command palette | Accepted |
| [0085](./0085-leave-room-for-toasts-below-the-snippet-form-on-every-screen.md) | Leave room for toasts below the snippet form on every screen | Accepted |
| [0086](./0086-a-command-palette-and-four-shortcuts-built-on-our-own-hooks.md) | A command palette and four keyboard shortcuts, built on our own hooks | Accepted |
| [0087](./0087-close-1-7-and-scope-1-7-1-to-the-december-audits-findings.md) | Close 1.7 and scope 1.7.1 to the December audit's findings | Accepted |
| [0088](./0088-when-a-toast-leaves-focus-goes-to-the-next-toast-or-back.md) | When a toast leaves, focus goes to the next toast, or back where it was | Accepted |
| [0089](./0089-one-press-twice-to-confirm-hook-with-no-timer-on-a-folders-delete.md) | One press-twice-to-confirm hook, with no timer on a folder's Delete | Accepted |
| [0090](./0090-close-1-7-1-and-scope-1-7-2-to-testing-what-isnt-tested.md) | Close 1.7.1 and scope 1.7.2 to testing what isn't tested | Accepted |
| [0091](./0091-drop-the-audit-quiz.md) | Drop the audit quiz | Accepted |
| [0092](./0092-close-1-7-2-and-scope-1-8-to-two-small-things-a-visitor-sees.md) | Close 1.7.2 and scope 1.8 to two small things a visitor sees | Accepted |
| [0093](./0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md) | Close 1.8 and scope 1.9 to OAuth for MCP clients | Accepted |
| [0094](./0094-one-oauth-connection-per-allow.md) | One OAuth connection per Allow | Accepted |
| [0095](./0095-cap-connected-apps-at-20-and-refuse-at-the-limit.md) | Cap connected apps at 20 and refuse at the limit | Accepted |
| [0096](./0096-disconnect-on-a-second-use-only-when-the-rest-checks-out.md) | Disconnect on a second use only when the rest of the request checks out | Accepted |
| [0097](./0097-close-1-9-and-scope-1-9-1-to-an-audit-of-the-oauth-server.md) | Close 1.9 and scope 1.9.1 to an audit of the OAuth server | Accepted |
| [0098](./0098-close-1-9-1-and-scope-1-9-2-to-the-oauth-audits-other-findings.md) | Close 1.9.1 and scope 1.9.2 to the OAuth audit's other findings | Accepted |
| [0099](./0099-close-1-9-2-and-scope-1-10-to-a-read-only-connection.md) | Close 1.9.2 and scope 1.10 to a read-only connection | Accepted; what a read-only app is told about saving superseded by [0100](./0100-tell-a-read-only-app-why-it-cant-save.md), and decision 4 (personal tokens) by [0102](./0102-close-1-10-and-scope-1-11-to-read-only-personal-tokens.md) |
| [0100](./0100-tell-a-read-only-app-why-it-cant-save.md) | Tell a read-only app why it can't save | Accepted; where it's said, and the wording, superseded by [0101](./0101-say-saving-is-off-in-the-search-tools-description.md) |
| [0101](./0101-say-saving-is-off-in-the-search-tools-description.md) | Say saving is off in the search tool's description | Accepted |
| [0102](./0102-close-1-10-and-scope-1-11-to-read-only-personal-tokens.md) | Close 1.10 and scope 1.11 to read-only personal tokens | Accepted |
| [0103](./0103-close-1-11-and-scope-1-11-1-to-an-audit-and-small-fixes.md) | Close 1.11 and scope 1.11.1 to an audit and small fixes | Accepted |
| [0104](./0104-close-1-11-1-and-scope-1-12-to-personal-tokens-that-expire.md) | Close 1.11.1 and scope 1.12 to personal tokens that expire | Accepted |
| [0105](./0105-close-1-12-and-scope-1-12-1-to-a-screen-reader-check-and-small-fixes.md) | Close 1.12 and scope 1.12.1 to a screen reader check and small fixes | Accepted |
| [0106](./0106-close-1-12-1-and-scope-1-13-to-search-by-meaning.md) | Close 1.12.1 and scope 1.13 to search by meaning | Accepted |

ADRs 0002 through 0008 were written retroactively in October 2026 to document decisions made during the initial build in April 2026. They describe the reasoning at the time, plus what we now know about each choice.
