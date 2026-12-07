# 0095. Cap connected apps at 20 and refuse at the limit

- **Status:** Accepted
- **Date:** 2026-12-07
- **Related:** `src/lib/oauth-authorize.ts`, `src/lib/oauth-store.ts`, `src/app/oauth/authorize/page.tsx`, [0024](./0024-remote-mcp-server-with-personal-access-tokens.md), [0025](./0025-serialize-snippet-creates-per-user-with-an-advisory-lock.md), [0093](./0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md), [0094](./0094-one-oauth-connection-per-allow.md)

**Who decided what.** Claude asked two questions, each with options and a recommendation: what happens at the limit, and what the number is. Ryan picked both recommended answers on 2026-12-07. The choices under "Smaller choices on the consent page" are Claude's, made while building it.

## In plain English

When an app like Claude Code wants to use your snippets, Snippr asks you first, on a page with Allow and Deny. Every Allow adds an app to your list of connected apps. This record says you can have 20. At 20, the page doesn't offer Allow. It asks you to disconnect one first.

## Context

[0094](./0094-one-oauth-connection-per-allow.md) made every press of Allow its own connection, so the same app on two machines can be disconnected one at a time. The cost was that nothing limited how many there could be, and it left the number to the consent page.

Two things make connections pile up in a way personal tokens don't:

- **Connecting again leaves the old one behind.** If Claude Code loses its sign-in and you connect it again, the old connection stays on your list until you disconnect it or it goes 30 days unused. Snippr can't tell that the new one replaces it.
- **It takes one click.** A personal token has to be named, copied, and pasted somewhere.

## What happens at the limit

1. **Refuse and explain.** The page has no Allow button. It says you've hit the limit, links to the Connect page, and offers to try again once you've made room. This is how the snippet, folder, and token limits work. **Cost:** a detour in the middle of connecting, and the app may have stopped waiting by the time you're back.
2. **Replace the least used one.** Allow always works, and the connection that has gone unused the longest is deleted to make room. **Cost:** something you still wanted can stop working without you choosing it. The page would have to warn you and name it, and since two connections to the same app look alike, the warning couldn't always say which machine it meant.

**Picked: option 1, as recommended.**

## The number

1. **20.** Twice the 10 personal tokens, to leave room for the leftovers. **Cost:** at worst, a list of 20 to read through.
2. **10.** The same as tokens, so one number to remember. **Cost:** someone who reconnects Claude Code often, on a few machines, could hit it within a month.
3. **50.** Almost nobody would reach it. **Cost:** a list that long is hard to use, since entries for the same app differ only by their dates.

**Picked: 20, as recommended.**

## What counts

A connection counts if it works or still could: it has a refresh token left to use, or a code the app hasn't traded yet. One that can never work again doesn't count, so it never takes a place from a new one.

The count and the new row share a lock per user, as for the other limits ([0025](./0025-serialize-snippet-creates-per-user-with-an-advisory-lock.md)). Without it, two presses of Allow at 19 could both count 19 and both go ahead. The store only offers `connect` from inside that lock, so no later code can add a connection and forget the limit.

## Smaller choices on the consent page

[0093](./0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md) designed the page. These filled gaps in it:

- **Signed out comes before everything.** The page looks the app up by fetching its document. It only does that for a signed-in member, so a stranger can't make Snippr fetch anything.
- **A mistake by a known app is sent back to the app.** Once the app and its return address have passed, any other problem, like a missing PKCE challenge, goes back as an OAuth error code such as `invalid_request`. The app can read that, and you couldn't do anything about it. Before they've passed, it's always an error page.
- **Extra scopes are ignored.** A request for `snippets` and something else gets `snippets`. A request for only something else gets `invalid_scope`. OAuth allows both, and refusing the first would break an app for asking politely. The token endpoint has to say which scope was given.
- **`resource` is required.** A request that doesn't name `/api/mcp` gets `invalid_target`. The MCP spec says clients must send it.

## Consequences

- **Good:** nobody's connections are cut off without them choosing which.
- **Good:** the limit can't be passed by pressing Allow twice at once, or by sending the form without the page.
- **Bad:** someone with 20 has to leave the page, disconnect one, and come back.
- **Bad:** an Allow the app never follows up on holds a place for up to 60 seconds without showing on the list.
- **Follow-up:** the limit page points to the Connect page, which has no Disconnect until the roadmap's "Connected apps" item. That comes before discovery, the item that first points any app at this page.
