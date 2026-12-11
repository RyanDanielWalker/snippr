# 0099. Close 1.9.2 and scope 1.10 to a read-only connection

- **Status:** Accepted
- **Date:** 2026-12-11
- **Related:** `docs/ROADMAP.md`, `src/lib/oauth-server.ts`, `src/lib/oauth-authorize.ts`, `src/lib/mcp.ts`, `src/app/oauth/authorize/page.tsx`, [0024](./0024-remote-mcp-server-with-personal-access-tokens.md), [0093](./0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md), [0094](./0094-one-oauth-connection-per-allow.md), [0098](./0098-close-1-9-1-and-scope-1-9-2-to-the-oauth-audits-other-findings.md)

**Who decided what.** Ryan picked the milestone on 2026-12-11, from three directions Claude offered with this one recommended: "let's do option 1, the read-only connection. Just scope it for our next session, don't begin the work." Claude laid out the five decisions below, each with its options and a recommendation, and this record was Proposed until he answered. He took all five as recommended the same day: "all as recommended".

## In plain English

Today, pressing Allow gives an app everything the MCP server can do: search your snippets, read them, and save new ones. After 1.10 you can say "search and read, but don't save" on the same page. An app connected that way isn't offered the save tool, and is refused if it tries to save anyway. The Connect page says which apps can save.

## Context

1.9.2 shipped on 2026-12-11. It's tagged `v1.9.2` on `f12156f`, with a [GitHub Release](https://github.com/RyanDanielWalker/snippr/releases/tag/v1.9.2), and left nothing scoped after it.

A *scope* is the name OAuth gives to what a token may do. For example, an app might hold the scope `files:read` and be refused when it tries to write a file. 1.9 shipped with one scope, `snippets`, which covers all three tools. A read-only connection went to Parked as its own item ([0093](./0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md), decision 4).

Claude offered three directions:

1. **A read-only connection.** **Cost:** medium. It touches the consent page, the MCP server, and the Connect page. It needs no new service.
2. **Semantic search with embeddings (pgvector).** **Cost:** large. It needs a new provider account and key, a migration, and a pass over every existing snippet. With the 50-snippet cap, few people would notice.
3. **A small polish release from Parked.** **Cost:** small, but it would be the third milestone in a row with little new to see.

Claude recommended option 1, because a visitor can see it and understand why it matters, and it builds on the OAuth code while that's fresh. Ryan picked it.

### What's already there

Read in the code on 2026-12-11:

- **The scope is already stored.** `OAuthConnection.scope` is a text column, filled with `snippets` when Allow is pressed (`src/lib/oauth-authorize.ts`). Codes and tokens reach it through their connection.
- **It's already sent back.** The token endpoint answers with `connection.scope`, both for a code and for a refresh (`src/lib/oauth-tokens.ts`).
- **Nothing reads it to decide anything.** `signInOAuth` in `src/lib/api-tokens.ts` looks it up and drops it, so `/api/mcp` can't tell one connection from another.
- **The MCP server is built fresh for each request** (`mcpServer` in `src/lib/mcp.ts`), so it can offer different tools to different connections.

So there's **no migration**.

### What the rules say

Read on 2026-12-11:

- **Claude asks for whatever the `401` names.** The MCP spec says a client should take the scope from the `401`'s `scope` first ([Scope Selection Strategy](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)), and [Anthropic's docs](https://claude.com/docs/connectors/building/authentication) say Claude does. So the app won't offer a read-only choice. It has to be on Snippr's page.
- **Giving less than was asked for is allowed, and has to be said.** RFC 6749, section 3.3: if the scope given is different from the one requested, the server "MUST include the "scope" response parameter to inform the client of the actual scope granted." Snippr's token endpoint already does.
- **Too little access is a `403`.** The MCP spec says a server MUST answer "invalid scopes or insufficient permissions" with a `403`, and SHOULD add `error="insufficient_scope"` and the scope that's needed in `WWW-Authenticate`.
- **Claude reacts to that `403` by asking you again.** This is called *step-up*: the app sends you back to the consent page to ask for more. [Anthropic's docs](https://claude.com/docs/connectors/building/lazy-authentication) say Claude does it only for a `403` with `insufficient_scope`, and treats any other `403` as final.
- **A broader scope has to count as the narrower one.** "Servers MUST account for scope hierarchies, where a broader scope implies narrower ones."

**Not answered by any page read:** what Claude does when it's given less than it asked for, and whether it keeps an old list of tools after you reconnect. Only a real connection shows that, so it's a roadmap item for Ryan before the release.

## Decisions inside the milestone

Claude recommended one option in each. Ryan took all five as recommended on 2026-12-11.

### 1. What the scopes are called

1. **Keep `snippets` for everything, and add `snippets:read` for search and read.** Every connection made since 1.9 holds `snippets`, so it keeps working and keeps meaning the same thing. An app that learned the name `snippets` earlier still asks for something valid. **Cost:** the names aren't a matching pair. A reader has to learn that `snippets` includes `snippets:read`.
2. **`snippets:read` and `snippets:write`,** as 0093 and the Parked item described. The names explain themselves. **Cost:** existing connections hold `snippets`, so either a migration rewrites those rows, or the code understands three names for good. It also makes "save but not read" possible, which nobody needs and which would want its own tests.

**Picked: option 1, as recommended.** It's the same feature with no migration and one fewer case.

### 2. How the choice looks on the consent page

1. **One checkbox, "Let it save new snippets", already ticked.** The page reads as it does today, and pressing Allow straight away does what it does today. Unticking it makes the connection read-only. **Cost:** someone who doesn't read the page gives the wider access. That access can add snippets but can't edit or delete any.
2. **The same checkbox, not ticked.** The safest default: you only give what you chose to give. **Cost:** someone who doesn't read the page gets a connection that can't save, and finds out later, in the app, when Claude says it has no way to. Fixing it means disconnecting and connecting again.
3. **Two choices, and neither is picked.** Nobody gives access by accident. **Cost:** an extra press for everyone, and an error to show when Allow is pressed with nothing chosen.

**Picked: option 1, as recommended.** The app asked to save, saving is half of what it's for, and the harm it can do is small. If it could edit or delete, the recommendation would be option 2.

A form that arrives without the field means read-only. A browser sends nothing for an unticked checkbox, so that's also the safe reading of a broken or hand-made form.

### 3. What a read-only app sees

1. **The save tool isn't offered, and a call to it anyway gets the `403`.** The model never sees a tool it can't use, so it doesn't try and fail. The `403` covers an app still working from an old list of tools, and keeps the spec's MUST. **Cost:** the check has to read the request before the MCP library does, because the library answers with a `200` once it has started. The library accepts a body that's already been read (`parsedBody`), so that's a few lines.
2. **The save tool is offered, and calling it gets the `403`.** This is the usual OAuth way, and lets Claude ask you for more. **Cost:** you said no to saving, and Claude would send you back to the consent page each time it wanted to.
3. **The save tool is offered, and calling it returns a message** like "This connection can only read." **Cost:** the model wastes a call to find out, and a `200` for a refused request isn't what the spec asks for.

**Picked: option 1, as recommended.** The text the server gives the model about itself (`INSTRUCTIONS`) also drops its line about saving for a read-only app.

### 4. Personal tokens

1. **Leave them as they are.** A personal token can still do everything. **Cost:** Cursor, and anything else that uses a pasted token, can't be read-only yet.
2. **Add the same choice when you make a token.** **Cost:** a migration, since `ApiToken` has no scope column, and a second form to change. It makes the milestone about half as big again.

**Picked: option 1, as recommended,** with the second as a new item in Parked. Most of what it would need is built here.

### 5. The version

1. **1.10.** The middle number goes up when a feature is added and nothing breaks. It comes after 1.9: version numbers aren't decimals, so 1.10 is "one, ten".
2. **2.0.** **Cost:** it says something broke or changed completely, and nothing did.

**Picked: 1.10, as recommended,** as version `1.10.0` and tag `v1.10`.

## How it fits together

This is the design the roadmap's items build, from the decisions above.

- **The names and the rule** live in `src/lib/oauth-server.ts`: the two scopes, and one small function that says whether a stored scope may save. Only `snippets` may. Text it doesn't recognize may not, so a mistake gives less access instead of more.
- **`/api/mcp`** gets the answer from sign-in. `TokenSignIn` gains whether this request may save: always for a personal token, by scope for an app. `mcpServer` registers `save_snippet` only when it may. A request that calls it anyway gets a `403` with `error="insufficient_scope"`, `scope="snippets"`, and `resource_metadata`.
- **The consent page** shows the checkbox only when the app asked for `snippets`. The scope stored is the smaller of what was asked for and what you chose. So an app that asks only for `snippets:read` never gets more, whatever the form says. An app that names no scope is treated as asking for `snippets`, as today.
- **A refresh can't widen anything.** The new tokens belong to the same connection, and the scope is read from there. That's true today, and it gets a test.
- **Discovery.** Both documents list both scopes. The `401` still names `snippets`, so Claude asks for the wider one and you choose on the page.
- **The Connect page** says what each app can do, next to its dates. There's no way to change it there: you disconnect and connect again. Every Allow is already its own connection ([0094](./0094-one-oauth-connection-per-allow.md)), so nothing else has to change.

**The order matters.** `/api/mcp` learns to refuse before the consent page learns to offer. Built the other way round, there would be a deploy where someone picks read-only and the app can still save.

## Consequences

- **Good:** you can let an app use your library without letting it add to it.
- **Good:** every connection and token that exists today keeps working, with no migration.
- **Good:** the scope Snippr already stores starts to mean something.
- **Bad:** "Checked against the spec" in `docs/ARCHITECTURE.md` says the rules about scope hierarchies and `403 insufficient_scope` don't apply, because there's one scope. They will apply, so each needs a row and a test.
- **Bad:** changing your mind means disconnecting and connecting again.
- **Bad:** how Claude behaves with less access than it asked for isn't documented. If Ryan's check goes badly, the design may have to change after most of it is built.
- **Follow-ups:** the roadmap's 1.10 section lists the items. Parked loses the read-only connection and gains read-only personal tokens.
