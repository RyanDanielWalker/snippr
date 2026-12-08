# 0096. Disconnect on a second use only when the rest of the request checks out

- **Status:** Accepted
- **Date:** 2026-12-08
- **Related:** `src/lib/oauth-tokens.ts`, `src/app/api/oauth/token/route.ts`, [0017](./0017-one-error-shape-shown-inline.md), [0024](./0024-remote-mcp-server-with-personal-access-tokens.md), [0093](./0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md), [0094](./0094-one-oauth-connection-per-allow.md), [0095](./0095-cap-connected-apps-at-20-and-refuse-at-the-limit.md)

**Who decided what.** Ryan accepted the token endpoint's design in 0093: what the tokens are, how long they last, and that a second use cancels the connection. The choices here are Claude's, made while building it. They fill gaps in that design by following the OAuth 2.1 draft ([version 17](https://www.ietf.org/archive/id/draft-ietf-oauth-v2-1-17.txt), read on 2026-12-08). Ryan wasn't asked about them separately.

## In plain English

After you press Allow, the app gets a *code*, and trades it at Snippr's *token endpoint* for the tokens it will use. A code works once. If the same code shows up a second time, someone may have a copy, so Snippr disconnects the app.

But a code travels through your browser's address bar, so a copy can end up in places like your browser history. Someone who finds an old one there can't get tokens with it, because they don't have the secret that goes with it. This record makes sure they can't disconnect your app with it either.

## Context

0093 says "a code used twice revokes everything it produced", and that the code must match the client, return address, resource, and PKCE verifier. It doesn't say which comes first. The order matters when a request has a used code *and* something else wrong.

*PKCE* is the secret in question. The app makes up a random *verifier*, sends only its hash to the consent page, and shows the verifier itself when it trades the code. So the code passes through the browser, and the verifier never does.

0093 also doesn't say which values an app may leave out. OAuth 2.1 differs from the older OAuth 2.0 there, and from the MCP spec.

## When a second use disconnects

1. **Any second use.** Check whether the code was used before anything else. It's the strictest reading of 0093, and the simplest. **Cost:** anyone holding an old code can disconnect the app, without the verifier. Nothing is stolen, but you'd have to press Allow again without knowing why.
2. **Only when everything else in the request is right.** Check the client, return address, verifier, and resource first. A wrong one gets a plain refusal. **Cost:** a thief who has the code but not the verifier goes unnoticed. They also get nothing.

**Picked: option 2.** The draft asks for it (section 7.5.3): a server "SHOULD NOT revoke any issued tokens when receiving a replayed authorization code that contains invalid parameters", because that would let someone with only the code cut off the real app. A second use with the right verifier is different. Whoever sent it has both secrets, so the tokens from the first use may be in the wrong hands.

Refresh tokens follow the same order, but there's less to check. A refresh token has no verifier. Holding it is the whole proof, so a used one disconnects the app unless the request names a different app or resource.

An expired code or refresh token that was *also* used still disconnects the app, for as long as its row exists. Being late doesn't make a copy less of a copy.

## What an app may leave out

| Value | Trading a code | Refreshing | Why |
| --- | --- | --- | --- |
| `code_verifier` | Required | Not used | The consent page never hands out a code without a challenge |
| `client_id` | Required | Checked if sent | The draft requires it for a code (4.1.3), and for a refresh says to check it if it's there (4.3.1) |
| `redirect_uri` | Checked if sent | Not used | OAuth 2.0 apps send it. OAuth 2.1 removed it, because PKCE does its job (10.2) |
| `resource` | Checked if sent | Checked if sent | The MCP spec says apps must send it. Tokens are always for the address you allowed, whatever is sent |

The alternative was to require all four everywhere, as a strict reading of 0093 would. **Cost:** an app that follows only OAuth 2.1 couldn't connect, and one that leaves `resource` out of a refresh would stop working an hour after it connected. It would add no safety. The store copies the resource from the code to its tokens, so leaving it out can't widen anything, and a *wrong* value is always refused. The consent page still requires `resource` ([0095](./0095-cap-connected-apps-at-20-and-refuse-at-the-limit.md)), since that's where the address gets decided.

## Smaller choices

- **The prefixes are `snippr-access_` and `snippr-refresh_`.** Personal tokens are `snippr_` followed by random characters, which can include letters and `_`. So a personal token could start with `snippr_access_` by chance, however unlikely. It can't start with `snippr-`.
- **One answer for every bad code or token.** Made up, expired, used, or another app's: all get `invalid_grant` with the same description. Different answers would tell a stranger which ones exist.
- **`scope` in a request is ignored.** There's only one scope, and the response always names it.
- **A crash answers `server_error`, with a `500`.** OAuth doesn't define a code for this at the token endpoint, so it borrows the one it has for the consent page, which the MCP SDK also knows. Snippr's usual `{ "error": "Something broke on our end. Try again." }` ([0017](./0017-one-error-shape-shown-inline.md)) would put a sentence where an app looks for a code.
- **No rate limit.** The codes and tokens are 32 random bytes, so there's nothing to guess. A bad request costs at most one indexed lookup, the same as a bad token at `/api/mcp`.

## Consequences

- **Good:** an old code from a browser history or a log is useless, both for getting in and for cutting the app off.
- **Good:** apps written for OAuth 2.0 and for OAuth 2.1 can both connect.
- **Good:** each disconnect is logged as "Disconnected an OAuth app:" with the app's id, so "why was I asked to Allow again?" has an answer in Vercel's logs.
- **Bad:** someone trying a stolen code without its verifier leaves no trace in the log.
- **Bad:** an app that retries because a reply got lost is still disconnected, for a refresh token and now for a code too. [0094](./0094-one-oauth-connection-per-allow.md) accepted that for refresh tokens. The draft names it as a known cost of rotating them (4.3.3).
- **Bad:** replacing a refresh token doesn't cancel the access token that came with it. That one runs out on its own, within the hour, so a request already on its way isn't refused.
