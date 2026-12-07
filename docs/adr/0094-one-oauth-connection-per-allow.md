# 0094. One OAuth connection per Allow

- **Status:** Accepted
- **Date:** 2026-12-07
- **Related:** `prisma/schema.prisma`, `src/lib/oauth-store.ts`, [0025](./0025-serialize-snippet-creates-per-user-with-an-advisory-lock.md), [0037](./0037-turn-on-row-level-security-with-no-policies.md), [0092](./0092-close-1-7-2-and-scope-1-8-to-two-small-things-a-visitor-sees.md), [0093](./0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md)

**Who decided what.** Claude laid out the two options below with a recommendation, and Ryan picked one connection per Allow on 2026-12-07. The choices under "What follows from it" are Claude's, made while building the tables.

## In plain English

When you press Allow on Snippr's consent page, Snippr stores a *connection*: a row that says "this app may use this person's snippets". Say you allow Claude Code on your laptop, and then on your desktop. This record decides that those are two connections, not one. You can disconnect the laptop and the desktop keeps working.

## Context

[0093](./0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md) designed the tables: a connection that belongs to a user and a client, with codes and tokens below it. It didn't say whether one user can have several connections to the same client. The database has to know, because "only one" is a rule it would enforce.

The same app on two machines looks the same to Snippr. A client's id is the address of a document that describes the app, so every copy of Claude Code sends the same id and the same name. Nothing in the request says which machine it came from.

The answer also decides how far a cancellation reaches. 0093 cancels a whole connection when a refresh token is used twice, because that can mean someone has a copy. Whatever shares the connection is cancelled with it.

## Options considered

1. **One per Allow.** Every press of Allow makes a new connection. Disconnect, and a leaked token, reach only the place that Allow was for. It's also the simplest to reason about: one connection has one code, so "cancel everything this code produced" is "delete the connection". **Cost:** two rows for the same app differ only by their dates. Connecting the same app again leaves the old row on the list until you disconnect it or it goes 30 days unused. And nothing limits how many there can be, so it needs a cap.
2. **One per app.** A second Allow adds tokens to the connection that's already there, held to one by a unique rule on user and client. The list stays short and needs no cap. **Cost:** Disconnect signs out every machine using that app, and so does one leaked refresh token on any of them. Each token would also need a link to the code that made it, so that a code used twice cancels only its own tokens.

## Decision

**Option 1, one per Allow.** The point of Disconnect is to cut off one thing you no longer trust or use. Losing every other machine along with it would make people hesitate to press it.

## What follows from it

- **A connection that can't work again goes away by itself.** It's dead when it has no code left to trade and no refresh token left to use. That happens when the app never finished connecting, or after 30 days unused. The list of connected apps leaves dead ones out, and the user's next Allow deletes them. There's no scheduled job. A dead connection can never come back, so it doesn't matter when its row is deleted.
- **Used codes and used refresh tokens are kept until they expire,** with the time of use in `usedAt`. 0093's fields didn't include that column, but its rule needs it. If a used token were deleted, its second use would look the same as a made-up token, and nobody would know a copy had leaked. A connection in constant use adds about 24 used refresh tokens a day, each kept for 30 days, so it holds around 720 rows at most.
- **Each token stores the address it's good for** (`resource`), copied by the store from the code or refresh token it replaces. 0093 has `/api/mcp` check that address on every request. Copying it inside the store means no caller can widen it.
- **Trading a code and rotating a refresh token both lock the connection's row first.** A *row lock* makes a second transaction that wants the same row wait until the first finishes. It does two jobs:
  - Two requests that bring the same refresh token at the same moment take turns. The first uses it, and the second sees that it's used. Without the lock both could read it as unused, and both would get new tokens.
  - A disconnect that arrives during a refresh waits for it, then deletes the new tokens too. Without the lock, each can end up holding a row the other is waiting for, which is called a *deadlock*. Postgres breaks one by failing one of the two. When Claude reproduced it by hand, the one that failed was the disconnect.

## Consequences

- **Good:** disconnecting one machine, or cancelling a leaked token, leaves the others alone.
- **Good:** no new table or column for telling machines apart, and no scheduled cleanup.
- **Bad:** the same app can be listed more than once, told apart only by when it was connected and last used.
- **Bad:** dead rows stay in the database until that user presses Allow again, or forever if they never do. They hold hashes of expired secrets, and they go with the user if the user is deleted.
- **Bad:** an app that retries a refresh because the reply got lost looks the same as a thief, so its connection is cancelled and you press Allow again. That comes from 0093's decision 3. One connection per Allow keeps it to that one machine.
- **Follow-up:** the consent page needs a cap on connections per user, counted under a lock like the other caps ([0025](./0025-serialize-snippet-creates-per-user-with-an-advisory-lock.md)). It's written into that roadmap item. The number is decided there.
