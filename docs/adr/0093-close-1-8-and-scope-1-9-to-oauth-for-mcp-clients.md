# 0093. Close 1.8 and scope 1.9 to OAuth for MCP clients

- **Status:** Accepted
- **Date:** 2026-12-06
- **Related:** `docs/ROADMAP.md`, `src/lib/mcp.ts`, `src/lib/api-tokens.ts`, `src/app/api/mcp/route.ts`, `src/app/connect/page.tsx`, [0004](./0004-nextauth-database-sessions-and-account-linking.md), [0012](./0012-demo-mode-as-expiring-guest-users.md), [0024](./0024-remote-mcp-server-with-personal-access-tokens.md), [0037](./0037-turn-on-row-level-security-with-no-policies.md), [0038](./0038-push-commits-with-a-migration-to-a-branch-first.md), [0090](./0090-close-1-7-1-and-scope-1-7-2-to-testing-what-isnt-tested.md), [0092](./0092-close-1-7-2-and-scope-1-8-to-two-small-things-a-visitor-sees.md)

**Who decided what.** Ryan picked the milestone on 2026-12-06: "option 1, scope OAuth for MCP but don't start". Claude laid out the six decisions below, each with its options and a recommendation, and this record was Proposed until he answered. He took all six as recommended the same day: "all as recommended".

## In plain English

1.9 lets claude.ai connect to Snippr the way it connects to other apps: you add Snippr as a connector, a Snippr page asks "Allow Claude to use your snippets?", you click Allow, and it works. No token to copy. Today only clients that let you paste a token, like Claude Code and Cursor, can use Snippr, and claude.ai's web connectors can't. Personal tokens stay exactly as they are.

A few terms come up throughout:

- **OAuth** is the standard way one app gets permission to act for you in another without seeing your password. "Sign in with GitHub" is OAuth with Snippr as the app asking. In 1.9 Snippr is the one being asked.
- **The authorization server** is the part that asks you for consent and hands out tokens. **The resource server** is the part the tokens unlock. Here both are Snippr: the consent page and token endpoint are the authorization server, and `/api/mcp` is the resource server.
- **An access token** is what the client sends with each MCP request, like a personal token, but it runs out after a short time. **A refresh token** is a second, longer-lived token the client trades in for a new access token when the old one runs out, without asking you again.
- **PKCE** (said "pixie") stops someone who intercepts the redirect from using it. Before sending you to the consent page, the client makes a random secret and sends only its hash. When it trades the code for tokens, it sends the secret itself, and Snippr checks the hash matches. A thief who grabbed the code from the URL doesn't have the secret.
- **Client registration** is how Snippr learns who a client is: its name and the addresses it may be sent back to. **CIMD** (Client ID Metadata Document) does this with a URL. The client's id *is* a web address, like `https://claude.ai/oauth/mcp-client.json` (an illustration, not the real one), and Snippr fetches that address to read the client's name and allowed return addresses. **DCR** (Dynamic Client Registration) is the older way: the client posts its details to an endpoint on Snippr, and Snippr stores them and gives it an id.

## Context

[0024](./0024-remote-mcp-server-with-personal-access-tokens.md) chose personal access tokens for MCP and named OAuth as the follow-up: "claude.ai's web connectors need OAuth, so they can't use Snippr yet. OAuth can be added later on top of this; the token table doesn't get in its way." It was Parked until now. 1.8 shipped on 2026-12-06, tagged `v1.8` on `d5b25d2`, with a [GitHub Release](https://github.com/RyanDanielWalker/snippr/releases/tag/v1.8), and left nothing scoped after it. Claude offered three directions: OAuth for MCP, token expiry on its own, and semantic search with pgvector. Ryan picked OAuth.

### What the MCP spec asks for

The newest MCP spec is version 2026-07-28 ([authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization)), read on 2026-12-06. What matters here:

- **The MCP server** must publish *protected resource metadata* (RFC 9728). That's a small JSON file at a fixed address that says "the authorization server for me is over there." For `https://snippr.dev/api/mcp` the address is `https://snippr.dev/.well-known/oauth-protected-resource/api/mcp`. A request without a valid token gets `401` with `WWW-Authenticate: Bearer resource_metadata="<that address>"`, which is how a client finds it. The server must check that a token was issued for it specifically, not for some other server. That check is called the *audience* check.
- **The authorization server** must follow OAuth 2.1 and publish its own metadata (RFC 8414) at `/.well-known/oauth-authorization-server`. That metadata lists its endpoints and must include `code_challenge_methods_supported`, or clients refuse to go on. PKCE with S256 is required. Clients send a `resource` parameter naming the MCP server (RFC 8707). For a public client, one with no secret, which is every client here, refresh tokens must be *rotated*: each use returns a new refresh token and kills the old one.
- **Registration:** clients should prefer pre-registered credentials, then CIMD if the server advertises `client_id_metadata_document_supported`, then DCR if it has a registration endpoint. DCR is marked deprecated as of 2026-07-28 and kept for at least twelve months. A server that accepts CIMD must check that the fetched document's `client_id` equals its URL, and must match the requested return address against the document's list exactly.
- **Scopes:** a client takes the scope from the `401`'s `scope` parameter first, then from `scopes_supported`. Servers should not list `offline_access`.
- Every authorization server endpoint must be HTTPS. Return addresses must be HTTPS or `localhost`.

### What claude.ai and Claude Code do

From Anthropic's [connector authentication docs](https://claude.com/docs/connectors/building/authentication), read on 2026-12-06:

- claude.ai follows the 2025-03-26, 2025-06-18, and 2025-11-25 authorization specs, and supports both CIMD and DCR "by default". It identifies itself "with the Client ID Metadata Document that Anthropic hosts for it, through Dynamic Client Registration, or with an OAuth client ID the customer registered with you."
- Its return address is exactly `https://claude.ai/api/mcp/auth_callback`, for the web, Desktop, and mobile apps alike.
- "Your authorization server needs to issue refresh tokens." Claude refreshes when it gets a `401`, and also up to five minutes before the stored expiry. A dead refresh token should get `invalid_grant`. A rotated refresh token comes back in the same response that kills the old one.
- The token endpoint must accept form-encoded bodies (`application/x-www-form-urlencoded`). Discovery and token requests time out after 10 seconds, refreshes after 30.
- The resource metadata's `resource` must match the connector URL exactly, and only the first authorization server listed is used.
- Requests come from `160.79.104.0/21`. Snippr on Vercel takes requests from anywhere, so nothing needs opening.

Claude Code also supports OAuth. Its client document is at `https://claude.ai/oauth/claude-code-client-metadata`, linked from the same page, and declares `http://localhost/callback` and `http://127.0.0.1/callback` as return addresses. It listens on a port it picks each time, so the docs say to match those two with the port ignored. The address of claude.ai's own client document isn't published: the docs say only that its `client_id` is an HTTPS URL that Anthropic hosts. If a server is set up with an `Authorization` header, Claude Code uses that and doesn't try OAuth. So everyone using a personal token today keeps working, even once `/api/mcp` starts advertising OAuth.

### What Snippr has already

- **Who you are** comes from NextAuth's database sessions ([0004](./0004-nextauth-database-sessions-and-account-linking.md)). The consent page can use the same session as every other page, so OAuth needs no new sign-in.
- **Personal tokens** are random, stored as SHA-256 hashes, looked up in one indexed query per MCP request, and now record a last use at most once an hour ([0092](./0092-close-1-7-2-and-scope-1-8-to-two-small-things-a-visitor-sees.md)).
- **The MCP SDK** (1.32.1) includes an OAuth server, but its handlers are written for Express, a different Node web framework, and can't be mounted in Next's Route Handlers. Its zod schemas for the OAuth documents (`OAuthMetadataSchema`, `OAuthProtectedResourceMetadataSchema`, `OAuthClientMetadataSchema`) don't need Express, and they're already installed.
- **The login page** always returns to `/dashboard` after sign-in (`src/components/LoginButton.tsx`). A consent page needs it to return to the consent page instead, with the request intact.
- **Framing is already refused** on every page (`frame-ancestors 'none'` and `X-Frame-Options: DENY` in `src/lib/security-headers.ts`). That protects a consent page from *clickjacking*, where another site shows the page in an invisible frame and tricks you into clicking Allow.
- Next serves Route Handlers under `.well-known` (`node_modules/next/dist/docs/01-app/02-guides/backend-for-frontend.md`).
- Every table has row-level security on, and `src/lib/row-level-security.db.test.ts` fails for a new table without it ([0037](./0037-turn-on-row-level-security-with-no-policies.md)).

## Decisions inside the milestone

Claude recommended one option in each. Ryan took all six as recommended on 2026-12-06.

### 1. Who runs the authorization server

1. **Snippr, in its own code** (`src/lib/oauth-*.ts` and a few routes), with no new dependency. The part of OAuth 2.1 needed here is narrow: one kind of grant (an authorization code with PKCE, then refresh), public clients only, so no client secrets, one resource, and one scope. Each rule becomes a small function with tests, like the rest of `src/lib`, and the SDK's schemas check the documents' shapes. **Cost:** Snippr owns security-sensitive code that a library would have had reviewed by many people. That cost is real. The milestone answers it with a test for every MUST in the spec it relies on, and a review item before release.
2. **The `oidc-provider` library.** Mature and certified, and it implements far more than needed. **Cost:** a new dependency. It expects to own its HTTP handling and its own login steps, so fitting it into Route Handlers means glue between its steps and NextAuth, plus a storage adapter for each of its models in Prisma. It brings OpenID Connect, a layer for proving identity, which Snippr doesn't need. Most of the work would be glue, and the glue is where the mistakes would be.
3. **A hosted service** like WorkOS AuthKit, Auth0, or Stytch, running the authorization server on its own domain. The spec allows that. **Cost:** the service has to know who a Snippr user is. Either it becomes Snippr's sign-in, replacing NextAuth for everyone, or it is bridged to Snippr's sessions through its own integration. Either way it adds a new account, a third party in every MCP sign-in, likely a bill past a free tier, and code a reader of this repo can't see.
4. **Replace NextAuth with Better Auth**, which has an MCP plugin. **Cost:** moving every user's sign-in, sessions, and linked accounts to a new library. That's a milestone of its own, with nothing a visitor sees.

**Picked: option 1, as recommended.** The subset is small enough to read in one sitting, which suits a project whose code is part of what's shown. And the security comes from following a short list of rules exactly, which tests can check one by one.

### 2. How a client registers

1. **CIMD only, from a list of trusted hosts.** Snippr advertises `client_id_metadata_document_supported` and has no registration endpoint. A client id must be an HTTPS URL on a host from a short list in `src/lib/`, starting with `claude.ai`, which serves Claude Code's document. The docs say only that Anthropic hosts claude.ai's own document, not on which domain. So a refused client id is logged and named on the error page, and if claude.ai's turns out to live elsewhere, that's how its host is found, at Ryan's check, and added. Snippr fetches the document with redirects off and limits on time and size. It checks the document's `client_id` equals the URL, and that the requested return address is in its `redirect_uris` exactly. The one exception is a `localhost` or `127.0.0.1` address, which matches with any port, as the docs ask for Claude Code. Trusting hosts rather than exact URLs means claude.ai's unpublished address needs no guess, as long as it's on a listed host. **Cost:** a client on another host, like a future Cursor with OAuth, can't connect until its host is added in a commit. Until then it uses a personal token, as it does today. And Snippr trusts whatever documents `claude.ai` serves, which is the same trust a user extends by using Claude at all.
2. **CIMD from any HTTPS URL.** Open to every client. **Cost:** Snippr would fetch any address a stranger names. That needs guarding against *server-side request forgery*: a request that tricks the server into fetching an address only it can reach, like a cloud metadata service. Guarding means refusing private addresses after looking up the name, with size and time limits and no redirects. That's fiddly on serverless and easy to get subtly wrong, for example when a name resolves to a public address when checked and a private one when fetched. The consent page would also have to vouch for clients nobody has seen.
3. **DCR.** Every client that supports the 2025-06-18 spec knows it. **Cost:** deprecated in the newest spec. It's an open endpoint where anyone can create rows, so it needs a rate limit and cleanup. And a client's name is whatever the client says it is.

**Picked: option 1, as recommended.** claude.ai supports CIMD by default, and it's the direction the spec is going. The list removes the fetch-anything risk entirely, since Snippr only ever fetches from hosts it names, at the cost of a one-line change per new client host.

### 3. What the tokens are, and how long they last

1. **Random tokens stored as hashes, like personal tokens.** An access token lasts 1 hour. A refresh token lasts 30 days and is replaced on every use. A refresh token used a second time means a copy leaked, so the whole connection is revoked: that's *reuse detection*, which OAuth 2.1 recommends for public clients. Each kind gets a prefix of its own, chosen so no personal token can start with it, so a leaked token says what it is. An MCP request still makes one indexed lookup, and Disconnect takes effect on the next request. The connection records its last use with 0092's once-an-hour rule (`shouldRecordUse`).
2. **Signed JWT access tokens.** A *JWT* is a token that carries its own contents, like the user id and expiry, plus a signature, so the server can check it without a database read. **Cost:** it can't be cancelled before it expires, so Disconnect would take up to an hour. It also needs a signing key to store, rotate, and keep secret. And the read it saves isn't one Snippr feels, since every MCP request already reads the database.
3. **Access tokens that last as long as the connection, with no refresh.** Simplest. **Cost:** the spec says access tokens should be short-lived, claude.ai's docs expect refresh tokens, and a leaked token would work until revoked, like a personal one.

**Picked: option 1, as recommended.** The hour is invisible, since claude.ai refreshes five minutes before it ends. The 30 days restart with every refresh, so a connection in use never expires, and one left unused for a month asks you to Allow again.

### 4. Scopes

A *scope* names what a token may do, like `read` or `write`.

1. **One scope, `snippets`,** covering all three tools, the same as a personal token. Named in the `401`'s `scope` and in `scopes_supported`. `offline_access` is not listed, as the spec says. A refresh token comes with every authorization code anyway, so no client needs to ask for one.
2. **`snippets:read` and `snippets:write`,** with a choice on the consent page, so you could connect read-only. **Cost:** a check on each tool, a `403 insufficient_scope` path for asking for more, and a consent page with a choice on it. claude.ai asks for whatever the `401` names, so the read-only choice would have to live on Snippr's page.

**Picked: option 1, as recommended.** A read-only connection goes in Parked as its own item.

### 5. The version

1. **1.9.** A version number's middle part goes up when features are added and nothing that worked before breaks. Personal tokens keep working.
2. **2.0.** Says something big changed. Nothing breaks, so it overstates it.

**Picked: 1.9, as recommended.**

### 6. Personal tokens stay as they are

Personal tokens don't change and don't gain an expiry in 1.9. They're what Claude Code and Cursor use today, and taking them away or making them expire would break working setups for no gain. The Parked item "An expiry on MCP tokens" stays, now about personal tokens only. OAuth connections expire by design (decision 3).

**Picked as recommended.**

## How it fits together

This is the design the roadmap's items build, from the decisions above.

- **Discovery.** `GET /.well-known/oauth-protected-resource/api/mcp` returns `resource: "https://snippr.dev/api/mcp"`, `authorization_servers: ["https://snippr.dev"]`, and `scopes_supported: ["snippets"]`. `GET /.well-known/oauth-authorization-server` returns the issuer `https://snippr.dev`, the authorization endpoint `/oauth/authorize`, the token endpoint `/api/oauth/token`, `response_types_supported: ["code"]`, `grant_types_supported: ["authorization_code", "refresh_token"]`, `code_challenge_methods_supported: ["S256"]`, `token_endpoint_auth_methods_supported: ["none"]`, `client_id_metadata_document_supported: true`, and `authorization_response_iss_parameter_supported: true`. The site's address comes from configuration (`NEXTAUTH_URL`), never from the request's `Host` header, which a client can set to anything.
- **The consent page,** `/oauth/authorize`, is a page, not an API route. Signed out, it sends you to log in and back to itself. The login page accepts a return address only if it's a path on Snippr starting `/oauth/authorize`, so it can't be used to send people elsewhere. That kind of hole is called an *open redirect*. Demo guests are refused, as they are for personal tokens ([0012](./0012-demo-mode-as-expiring-guest-users.md), [0024](./0024-remote-mcp-server-with-personal-access-tokens.md)). The page checks the request before showing anything: a client on the trusted list, a return address in its document, S256, a `resource` naming `/api/mcp`, and the `snippets` scope. A bad client id or return address gets an error page, never a redirect, because redirecting to an address that failed the check is exactly what an attacker wants. Then it shows the client's name, the host it will return to, and what it can do, with Allow and Deny. The spec requires showing that host. For a `localhost` return address, which is how Claude Code gets the code back on your own machine, the page says so in words: "It will send you back to a program on this computer." Allow makes a code that lasts 60 seconds and works once, stored as a hash with the PKCE challenge, the return address, and the resource, and redirects back with `code`, `state`, and `iss`. Deny redirects back with `error=access_denied`.
- **The token endpoint,** `POST /api/oauth/token`, takes form-encoded bodies. For a code, it checks the code exists, hasn't expired or been used, and matches the client, return address, resource, and PKCE verifier. Then it returns an access token, a refresh token, `token_type: "Bearer"`, `expires_in: 3600`, and the scope. A code used twice revokes everything it produced. For a refresh token, it rotates as decision 3 says. Errors use OAuth's own shape (`{ "error": "invalid_grant" }` and the like) with `Cache-Control: no-store`, not Snippr's `{ error }` message ([0017](./0017-one-error-shape-shown-inline.md)), because clients read them by code.
- **`/api/mcp`** accepts either a personal token or an OAuth access token. For an access token, it checks expiry, that the resource it was issued for is `/api/mcp`, and that its connection hasn't been revoked. A missing or bad token gets `401` with `resource_metadata` and `scope` in `WWW-Authenticate`.
- **The Connect page** gains "Connected apps": each connection's client name, when it was made, and its last use, with a Disconnect button that deletes the connection and its tokens.
- **Data.** One migration adds three tables, each with row-level security on and an index on each foreign key. A *connection* belongs to a user and a client, and holds the client's name, the scope, and the last use. An *authorization code* belongs to a connection and holds the code's hash, the PKCE challenge, the return address, the resource, and the expiry. A *token* belongs to a connection and holds the token's hash, whether it's an access or refresh token, and the expiry. Expired codes and tokens are deleted when their connection next issues new ones. Deleting a user deletes everything below it.
- **The route rule changes.** `CLAUDE.md` says every Route Handler resolves the user from the session, or from a bearer token for `/api/mcp`. The token endpoint has neither: what it checks is the code or refresh token plus the PKCE verifier. And the two metadata routes are public by design. The rule gains those three exceptions, named, in the item that adds them.
- **Tests.** Each rule is a function with unit tests. The PKCE check uses the worked example from RFC 7636's appendix B, so it's checked against the standard and not only against itself. The stores get `*.db.test.ts` tests. An end-to-end test plays the client: it reads the metadata, opens the consent page as a signed-in member, clicks Allow, trades the code, calls `/api/mcp`, refreshes, checks the old refresh token is now refused, and disconnects. Its client document is served by a local fake, the way the fake Claude stands in for Anthropic ([0090](./0090-close-1-7-1-and-scope-1-7-2-to-testing-what-isnt-tested.md)). The e2e build adds the fake's host to the trusted list through a variable production never sets, and accepts only `localhost` there. CIMD client ids must be HTTPS, so this is the one place plain HTTP is let through, and only on the test build.
- **The real check is Ryan's.** After the release deploys, he adds `https://snippr.dev/api/mcp` as a custom connector in claude.ai and runs a search, and in Claude Code adds it without a header and signs in through the browser.

## Consequences

- **Good:** claude.ai on the web, Desktop, and phone can use Snippr, with a consent page instead of a copied secret.
- **Good:** an OAuth connection expires when unused and can be disconnected from the Connect page. A leaked access token stops working within the hour.
- **Good:** no new dependency, and the whole flow is in the repo to read.
- **Good:** personal tokens and every setup using one keep working.
- **Bad:** Snippr owns an authorization server. Every MUST it relies on needs a test, and a mistake here can hand out access to someone's library.
- **Bad:** a migration with three tables, so those commits go to a branch first ([0038](./0038-push-commits-with-a-migration-to-a-branch-first.md)).
- **Bad:** clients not on the trusted list can't use OAuth until they're added. Clients that only know DCR can't use it at all. Both can still use personal tokens.
- **Bad:** the route rule in `CLAUDE.md` gains three named exceptions.
- **Bad:** it's several sessions of work, larger than any milestone since 1.0.
- **Follow-ups:** the roadmap's 1.9 section lists the items. Parked gains a read-only scope, and DCR in case a client needs it. "An expiry on MCP tokens" stays in Parked, now about personal tokens only.
