# 0102. Close 1.10 and scope 1.11 to read-only personal tokens

- **Status:** Accepted, supersedes decision 4 of [0099](./0099-close-1-9-2-and-scope-1-10-to-a-read-only-connection.md)
- **Date:** 2026-12-23
- **Related:** `docs/ROADMAP.md`, `prisma/schema.prisma`, `src/lib/api-tokens.ts`, `src/lib/mcp.ts`, `src/components/ConnectClient.tsx`, [0024](./0024-remote-mcp-server-with-personal-access-tokens.md), [0038](./0038-push-commits-with-a-migration-to-a-branch-first.md), [0099](./0099-close-1-9-2-and-scope-1-10-to-a-read-only-connection.md), [0101](./0101-say-saving-is-off-in-the-search-tools-description.md)

**Who decided what.** Ryan picked the milestone on 2026-12-23, from three directions Claude offered with this one recommended: "let's do read-only personal tokens, scope it out". Claude laid out the five decisions below, each with its options and a recommendation, and this record was Proposed until he answered. He took all five as recommended the same day: "all as recommended".

## In plain English

A *personal token* is the long `snippr_...` text you make on the Connect page and paste into an app, the way Cursor connects. Today every personal token can search your snippets, read them, and save new ones. After 1.11 you can make one that searches and reads but can't save. It's the choice 1.10 added to the Allow page, for the apps that don't use that page.

## Context

1.10 shipped on 2026-12-23. It's tagged `v1.10` on `9214139`, with a [GitHub Release](https://github.com/RyanDanielWalker/snippr/releases/tag/v1.10), and left nothing scoped after it. It gave apps that connect through OAuth a read-only choice, and left personal tokens for later ([0099](./0099-close-1-9-2-and-scope-1-10-to-a-read-only-connection.md), decision 4).

Claude offered three directions:

1. **Read-only personal tokens.** **Cost:** small to medium. It needs a migration and a change to the form that makes a token.
2. **A small polish release from Parked.** **Cost:** small, with little new to see.
3. **Semantic search with embeddings.** **Cost:** large. It needs a new provider account, and with the 50-snippet cap few people would notice.

Claude recommended option 1, because it closes the gap 1.10 left. Ryan picked it.

### What's already there

Read in the code on 2026-12-23:

- **The server can already refuse a save.** Sign-in returns `maySave`, and `src/lib/mcp.ts` uses it to leave out the save tool and to answer a save with a `403`. For a personal token, `signInPersonal` in `src/lib/api-tokens.ts` always sets it to true.
- **The names and the rule exist.** `src/lib/oauth-server.ts` has the scopes `snippets` and `snippets:read`, and `scopeMaySave`, which says yes only to `snippets`. A *scope* is a short name for what a token may do.
- **The Connect page can already show it.** Tokens and apps share one row component, which prints "Can search and read, not save" when it's told whether the row can save. Tokens don't tell it.
- **A token has nowhere to keep the choice.** `ApiToken` stores a name, a hash, and dates. So this needs a **migration**, a change to the shape of the database.
- **The explanation is written for apps.** A read-only app's search tool tells Claude to say "disconnect this app on snippr.dev/connect, connect it again". The `403` says much the same. A token has nothing to disconnect. You make a new one and paste it in.

## Decisions inside the milestone

Claude recommended one option in each. Ryan took all five as recommended on 2026-12-23.

### 1. How a token's access is stored

1. **A `scope` column, holding the same two names apps use.** `OAuthConnection` already has one, so one rule, `scopeMaySave`, answers for both. **Cost:** it's text, so the database would accept a word that means nothing. The rule reads any such word as "can't save".
2. **A yes-or-no column, `canSave`.** It can only hold the two answers there are. **Cost:** the same fact is then stored in two ways, one for tokens and one for apps, and a third kind of access later would need another migration.

**Picked: option 1, as recommended.** In both, the column gets a default that means "can save". The migration fills every existing token with it, so nothing you've pasted anywhere changes. It also keeps the live site working while the new version builds: the old code doesn't know about the column, and a token made in those few minutes gets the default.

### 2. How the choice looks on the form

1. **One checkbox under the name, "Let it save new snippets", already ticked.** It's the same words and the same starting point as the Allow page. **Cost:** someone who doesn't read it makes a token that can save, which is what every token does today.
2. **The same checkbox, not ticked.** The safest default. **Cost:** the two places where you make this choice would start differently, and someone who doesn't read it finds out later, in Cursor, and has to make another token.

**Picked: option 1, as recommended,** for the reasons in 0099, decision 2: saving is half of what the connection is for, and it can add snippets but never edit or delete one.

### 3. What a read-only token gets if an app tries to save

In every option the save tool isn't offered, so this is only for an app still working from an old list of tools.

1. **A `403` with a message written for tokens, and no invitation to ask for more.** The message says to make a new token with saving on. **Cost:** tokens and apps get slightly different answers, so there are two cases to test.
2. **The same `403` apps get.** Its header names `insufficient_scope` and points to the Allow page. **Cost:** that header is what makes Claude send you to the Allow page to ask for more ([0099](./0099-close-1-9-2-and-scope-1-10-to-a-read-only-connection.md), "What the rules say"). You'd be asked to connect a second way because of a token you made read-only on purpose. How each app acts when it already has a pasted token wasn't tested.

**Picked: option 1, as recommended.** Anthropic's docs say Claude treats a `403` without that code as final, and here it is final.

### 4. Changing a token you already have

1. **You can't. Make a new one and revoke the old one.** Apps work this way too. **Cost:** to make an existing token read-only, you have to paste a new one into the app.
2. **A switch on each token's row.** Nothing to paste again. **Cost:** a new endpoint, with its own ownership check and tests, and another control on every row. An app can go on working from its old list of tools until it reconnects. Connected apps wouldn't have the switch, or would need one as well.

**Picked: option 1, as recommended.** The switch can be added later without undoing anything.

### 5. Whether tokens also get an expiry date

This is in Parked, and it touches the same table and the same form.

1. **Leave it in Parked.** **Cost:** if it's built later, that's a second migration and a second change to the form.
2. **Build it now.** **Cost:** it needs decisions of its own: how long, who picks, whether existing tokens expire, and what an app shows when one runs out. It would about double the milestone.

**Picked: option 1, as recommended.** A second small migration is cheap, and last-used dates have only been collected since 1.8.

## How it fits together

This is the design the roadmap's items build, from the decisions above. The details here that no decision covers are Claude's choices, and change if Ryan says so.

- **The database.** `ApiToken.scope` is required text with the default `snippets`. The migration only adds, so it works with the code already live.
- **Sign-in.** `findUser` in `src/lib/token-store.ts` returns the scope with the token, and `signInPersonal` answers with `scopeMaySave(scope)`.
- **The words a model reads.** `SAVING_OFF` in `src/lib/mcp.ts` gets a second version for tokens. It says the user made this token without saving, and that turning it on means making a new token on snippr.dev/connect with the box ticked and putting it in the app's settings. It goes in the same two places, the search tool's description and the instructions ([0101](./0101-say-saving-is-off-in-the-search-tools-description.md)).
- **Making a token.** The page sends the name and the choice, as true or false. A request without the choice gets a `400`. The Allow page reads a missing choice as "no", because a browser sends nothing for an unticked box. This request is JSON, which can say `false`, so there's no need to guess. The one person who'd see it is someone with the Connect page open from before the deploy, and the message tells them to refresh.
- **The list of tokens.** Every token's row says what it can do, in the words apps already use. Existing tokens say "Can search, read, and save".
- **The version is 1.11,** as `1.11.0` and tag `v1.11`. It adds a feature and breaks nothing, the rule 0099 used.

**The order matters.** The server learns to respect a token's scope before the form offers the choice. Built the other way round, someone could make a "read-only" token that saves.

**The push with the migration goes to a branch first** ([0038](./0038-push-commits-with-a-migration-to-a-branch-first.md)).

## Consequences

- **Good:** anything that connects to Snippr can be made read-only, however it connects.
- **Good:** every existing token keeps working and keeps saving.
- **Good:** one rule decides who may save, for tokens and apps alike.
- **Bad:** changing your mind means making a new token and pasting it in again.
- **Bad:** 0099's "personal tokens can always save" stops being true, and `docs/ARCHITECTURE.md` says it in several places. Each has to change with the code.
- **Not known yet:** what Cursor shows its model. 1.10 found that claude.ai and Claude Code differ on this, so the roadmap has a try in Cursor before the release.
