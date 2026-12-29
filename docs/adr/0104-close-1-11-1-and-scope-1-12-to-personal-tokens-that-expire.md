# 0104. Close 1.11.1 and scope 1.12 to personal tokens that expire

- **Status:** Accepted
- **Date:** 2026-12-29
- **Related:** `docs/ROADMAP.md`, `src/lib/api-tokens.ts`, `src/lib/token-store.ts`, `src/lib/mcp.ts`, `src/app/connect/page.tsx`, `src/components/ConnectClient.tsx`, [0024](./0024-remote-mcp-server-with-personal-access-tokens.md), [0092](./0092-close-1-7-2-and-scope-1-8-to-two-small-things-a-visitor-sees.md), [0093](./0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md), [0102](./0102-close-1-10-and-scope-1-11-to-read-only-personal-tokens.md)

**Who decided what.** Ryan picked the milestone on 2026-12-29, from three directions Claude offered with this one recommended: "1's good, scope it for next session". Claude laid out the five decisions below, each with its options and a recommendation, and this record was Proposed until Ryan answered. Ryan took all five as recommended the same day: "I'd like to do whatever you recommend".

## In plain English

A *personal token* is the long `snippr_...` text you make on the Connect page and paste into an app, the way Cursor connects. Today it works until you revoke it. Say you try an app in October, paste a token into its settings, and never open it again. A year later that token still opens your library, and it's still sitting in a file on that laptop. After 1.12, a token nobody uses stops working by itself.

## Context

1.11.1 shipped on 2026-12-29. It's tagged `v1.11.1` on `0c44320`, with a [GitHub Release](https://github.com/RyanDanielWalker/snippr/releases/tag/v1.11.1), and left nothing scoped after it.

Claude offered three directions:

1. **Personal tokens that expire.** Claude called it medium-sized and said it needs a migration.
2. **Semantic search with embeddings.** **Cost:** large. It needs a new provider account, and with the 50-snippet cap few people would notice.
3. **Stop adding features for now.** **Cost:** Parked waits.

Claude recommended option 1, because it finishes the work on access from 1.10 and 1.11. Ryan picked it.

**One thing Claude said then was wrong.** It only needs a migration if a token gets a date of its own. If a token stops because it's unused, everything needed is already stored. That's decision 1.

Expiry has been put off three times: [0092](./0092-close-1-7-2-and-scope-1-8-to-two-small-things-a-visitor-sees.md), decision 5, wanted last-used dates first, [0093](./0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md), decision 6, kept personal tokens as they were while OAuth was built, and [0102](./0102-close-1-10-and-scope-1-11-to-read-only-personal-tokens.md), decision 5, kept 1.11 small.

### What's already there

Read in the code on 2026-12-29:

- **Every token has two dates.** `createdAt` is when it was made. `lastUsedAt` is when an app last signed in with it, saved at most once an hour, and empty if none has. It was added on 2026-12-06, so an empty one can also mean "last used before that day".
- **Connected apps already expire by going unused.** An app that signs in through the Allow page holds a refresh token that lasts 30 days and is replaced each time it's used. So an app in use stays connected, and one left alone for a month has to ask again.
- **Sign-in knows the time.** `signInWithToken` in `src/lib/api-tokens.ts` is given `now` and uses it for an app's token. For a personal token it doesn't.
- **A token that fails gets a `401`,** the status for "I don't know who you are". The message is "That token doesn't work. Make a new one on snippr.dev/connect."
- **No token is older than 2026-10-21,** the day tokens were added. So none can be 90 days old before 2027-01-19.

### What others do

Read on 2026-12-29:

- **GitHub** offers both kinds. You choose a date when you make a token, and "no expiration" is allowed. It also "automatically removes personal access tokens that haven't been used in a year" ([docs](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)).
- **GitLab** requires a date by default, at most 365 days away ([docs](https://docs.gitlab.com/user/profile/personal_access_tokens/)).
- **The standard for these tokens** has one error code for all of this. `invalid_token` means a token is "expired, revoked, malformed, or invalid for other reasons", and goes with a `401` ([RFC 6750, section 3.1](https://www.rfc-editor.org/rfc/rfc6750#section-3.1)). Snippr already sends it.
- **Claude Code** shows a server whose pasted token is refused as a failed connection, with the status and any error text the server sent ([docs](https://code.claude.com/docs/en/mcp)). Claude read part of that page as a summary, so this gets tried before the release.

## Decisions inside the milestone

Claude recommended one option in each. Ryan took all five as recommended on 2026-12-29.

### 1. What makes a token stop

1. **A date you pick when you make it.** For example, "90 days", and on that day it stops, used or not. It's the only option that limits a *stolen* token someone keeps using. **Cost:** an app you use every day breaks on a date you've forgotten, and you have to paste a new token in. It needs a migration, a new control on the form, and an answer for tokens that have no date.
2. **Going unused.** Each use starts the count again, as it does for connected apps. A working setup never breaks, and the token that stops is the one you forgot. It needs no migration and no new choice on the form. **Cost:** a stolen token that's being used keeps working until you revoke it. The Connect page's "Last used" date is the only sign of it.
3. **Both.** What GitHub does. **Cost:** the work of both, and two reasons a token can stop, which the page and the messages have to tell apart.

**Picked: option 2, as recommended.** The problem this milestone is for is the forgotten token, and this is aimed at exactly that. It also means one idea covers everything that connects: use it and it stays, leave it and it goes. A date can be added later as option 3 without undoing anything.

Option 1 or 3 would be the better pick if limiting a stolen token mattered more than never breaking an app that works.

### 2. How long, and who picks

This follows from decision 1's option 2. With a date, it would have been a list of lengths on the form.

1. **30 days, for every token.** The same as connected apps. **Cost:** coming back after a month away costs more here. An app that lost its connection opens the Allow page and you press a button. A token has to be made, copied, and pasted into a settings file.
2. **90 days, for every token.** Long enough for a holiday or a project on pause. **Cost:** a forgotten token works for up to three months. Tokens and apps have different numbers to remember.
3. **A year, for every token.** GitHub's number. **Cost:** very few people would ever see it happen, and a forgotten token has a long time to be found.
4. **You pick per token.** **Cost:** a migration and another choice on the form, for a number most people have no reason to care about.

**Picked: option 2, as recommended.**

### 3. Tokens you already have

1. **The same rule, from the day it ships.** **Cost:** a token whose last use was before 2026-12-06 has no last-used date, so it's counted from the day it was made and can stop sooner than 90 days after its real last use. For example, one made on 2026-10-21 and last used on 2026-12-05 would stop on 2027-01-19, after 45 days. A token used at any time since 2026-12-06 has a date and isn't affected.
2. **Start every existing token's 90 days on the day it ships.** Nobody is surprised. **Cost:** a date written into the code, or a migration that fills in dates that aren't true.
3. **Leave existing tokens alone.** **Cost:** the oldest tokens, the likeliest to be forgotten, are the ones that would never stop. It also needs a migration to mark which they are.

**Picked: option 1, as recommended.** The case it gets wrong is narrow, and it closes for good 90 days after 2026-12-06.

### 4. What the Connect page does with a token that stopped

1. **It stays on the list and says so,** like "Stopped working Mar 29, 2027", until you press Revoke. When an app stops connecting, this page is where you find out why, and the name tells you which app. **Cost:** old rows stay until you clear them, and each still counts toward the limit of 10.
2. **It disappears.** Connected apps work this way. **Cost:** an app stops working and the page has no trace of the token it used.
3. **It stays, with a button that turns it back on.** Nothing to paste again. **Cost:** a new endpoint with its own ownership check and tests. And a token that sat forgotten in a file for months comes back with one press, which undoes the point.

**Picked: option 1, as recommended.**

### 5. What the app is told

All options are a `401`, as now.

1. **Why it stopped, and what to do.** Something like: "That token stopped working because it wasn't used for 90 days. Make a new one on snippr.dev/connect and put it in this app's settings." It gives nothing away, since only someone holding the real token can get this answer. **Cost:** sign-in has to report why it refused, where today it only says no.
2. **The message every bad token gets.** No new code. **Cost:** a setup that worked before now says "That token doesn't work", and you're left guessing whether you broke something.

**Picked: option 1, as recommended.**

## How it fits together

This is the design the roadmap's items build, from the decisions above. The details here that no decision covers are Claude's choices, and change if Ryan says so.

- **The rule is one small function,** given a token's two dates and the time. It says when the token stops: 90 days after its last use, or after it was made if it's never been used. Sign-in and the Connect page both ask it, so the page can't promise a date that sign-in doesn't keep.
- **Nothing is deleted and nothing runs on a schedule.** The rule is worked out each time a token is looked at. A stopped token can't sign in, so its last use never moves and it stays stopped. The one way it could wake up is if the 90 in the code were raised later.
- **The database doesn't change.** `findUser` in `src/lib/token-store.ts` returns `createdAt` as well, which it already has.
- **The page says it before it happens.** Each token's row gets the date it will stop unless it's used, and a sentence by the form gives the rule.
- **The page and the server ship in one push.** Either one alone would be untrue for a while: a date nothing enforces, or tokens that stop without the page saying why.
- **Connected apps don't change.** They keep their 30 days.
- **The version is 1.12,** as `1.12.0` and tag `v1.12`. It adds something a person will notice. By [0102](./0102-close-1-10-and-scope-1-11-to-read-only-personal-tokens.md)'s rule a middle number shouldn't break anything, and this does end tokens that used to last forever, so the release notes say that first.

**If a date is added later** (decision 1, option 3): `ApiToken` would gain an optional `expiresAt`, empty for every token that exists, which means "no date". The form would gain a list of lengths. The migration only adds, so it would work with the code already live, and its push would go to a branch first ([0038](./0038-push-commits-with-a-migration-to-a-branch-first.md)).

## Consequences

- **Good:** a forgotten token stops being a way in, without anyone having to remember it.
- **Good:** an app in regular use never breaks.
- **Good:** no migration, so every commit can go straight to `main`.
- **Bad:** a stolen token that's in use still works until it's revoked.
- **Bad:** an app used less than once every 90 days needs a new token each time.
- **Bad:** [0024](./0024-remote-mcp-server-with-personal-access-tokens.md)'s "tokens don't expire" stops being true, so the docs that describe tokens change with the code.
- **Not known yet:** what Cursor shows when a token is refused, and how clearly Claude Code passes the message on. The roadmap tries both before the release. That has to be on the local app: nobody can wait 90 days, and changing a date in production's database by hand is off limits.
