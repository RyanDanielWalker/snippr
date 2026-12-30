import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { readRequestBody } from "@modelcontextprotocol/sdk/server/requestBody.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { apiError, unexpectedError } from "@/lib/api-errors";
import { errorMessage } from "@/lib/api-client";
import {
  bearerToken,
  signInWithToken,
  type SignInDeps,
  type SignInRefusal,
  type TokenSignIn,
  type TokenStore,
} from "@/lib/api-tokens";
import { searchSnippets, type AiSearchDeps } from "@/lib/ai-search";
import { LANGUAGES } from "@/lib/field-limits";
import {
  bearerChallenge,
  insufficientScopeChallenge,
} from "@/lib/oauth-metadata";
import {
  ACCESS_TOKEN_PREFIX,
  REFRESH_TOKEN_PREFIX,
  SAVE_CHOICE_LABEL,
  type OAuthServer,
} from "@/lib/oauth-server";
import type { OAuthStore } from "@/lib/oauth-store";
import { createSnippet, getSnippet, type SnippetStore } from "@/lib/snippets";
import { shouldRecordUse } from "@/lib/token-last-used";
import { UNUSED_DAYS } from "@/lib/token-stops";

/**
 * The MCP server at `/api/mcp` (see docs/adr/0024), minus Next and Prisma.
 *
 * Stateless: every request is signed in by its token, either a personal one
 * or an app's OAuth access token (docs/adr/0093), gets a fresh server,
 * and is answered as plain JSON, so nothing has to live between requests
 * on Vercel. The tools call the same functions the Route Handlers do and
 * turn their `Response` into a tool result, so the rules (ownership, the
 * cap, the rate limit, the field limits) are the API's, not copies.
 */

export type McpDeps = SignInDeps & {
  snippets: SnippetStore;
  search: AiSearchDeps;
  /** Saves when a personal token was last used (docs/adr/0092). */
  recordTokenUse: TokenStore["recordUse"];
  /** The same for an app connected through OAuth. */
  recordConnectionUse: OAuthStore["recordUse"];
  /**
   * Snippr's own addresses, for the `401` to point an app at. A function,
   * like `oauthResource`, so it's only read when a request is refused.
   */
  oauthServer: () => OAuthServer;
  /**
   * Runs work once the response has been sent, so the client never waits
   * on it. `after` from next/server in the route; tests pass their own.
   */
  afterResponse: (work: () => Promise<void>) => void;
  now?: () => Date;
  log?: (...args: unknown[]) => void;
};

/**
 * Why there's no save tool, by what signed in. It goes in a tool's
 * description because claude.ai doesn't seem to show its model the
 * instructions below (docs/adr/0101). Told nothing, Claude took the missing
 * tool to mean Snippr can't save at all, and tried to do it through a browser.
 *
 * Two versions because the way to turn saving on differs: a personal token
 * has nothing to disconnect, and what it may do can't be changed
 * (docs/adr/0102, decision 4).
 */
const SAVING_OFF: Record<TokenSignIn["kind"], string> = {
  oauth: `This app can't save: the user turned saving off when they connected it. To turn it on, they disconnect this app on snippr.dev/connect, connect it again, and leave "${SAVE_CHOICE_LABEL}" ticked.`,
  personal: `This app can't save: the user turned saving off when they made the token it signs in with. To turn it on, they make a new token on snippr.dev/connect, leave "${SAVE_CHOICE_LABEL}" ticked, and put the new token in this app's settings in place of the old one.`,
};

/** What the server tells the model about itself. Not every app passes it on. */
const INSTRUCTIONS = `Snippr is the user's own library of code snippets and AI prompts.
Search it when the user asks for code or a prompt they may have saved before,
and save to it when they ask to keep something. Every snippet belongs to the user.`;

const readOnlyInstructions = (
  kind: TokenSignIn["kind"],
) => `Snippr is the user's own library of code snippets and AI prompts.
Search it when the user asks for code or a prompt they may have saved before.
Every snippet belongs to the user.

${SAVING_OFF[kind]} If they ask to save something, say so, and don't save it to
Snippr some other way unless they ask.`;

const SEARCH_DESCRIPTION =
  "Finds snippets in the user's library that match a description, using Claude. Searches every folder, but not snippets the user archived or deleted. Returns the matches, best first, with their contents.";

/** The one tool a token or connection without `snippets` may not use. */
const SAVE_TOOL = "save_snippet";

export async function handleMcpRequest(
  deps: McpDeps,
  req: Request,
): Promise<Response> {
  const now = (deps.now ?? (() => new Date()))();
  const result = await signInWithToken(deps, req, now);
  // Returns before recordUseLater, so trying a stopped token doesn't count as
  // a use. If it did, one try would start its 90 days again.
  if (!result.ok) return refused(deps, req, result.reason);
  const { signIn } = result;
  recordUseLater(deps, signIn, now);
  if (!signIn.maySave && (await asksToSave(req))) {
    return saveRefused(deps, signIn.kind);
  }

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await mcpServer(deps, signIn).connect(transport);
  return transport.handleRequest(req);
}

/**
 * Whether a JSON-RPC body calls `save_snippet`, alone or anywhere in a
 * *batch*, which is several messages sent as one JSON array. A batch with a
 * save in it is refused whole: an HTTP request gets one status, and a `403`
 * that also ran the searches beside it would be harder to reason about than
 * one that ran nothing.
 */
export function callsSave(body: unknown): boolean {
  const messages: unknown[] = Array.isArray(body) ? body : [body];
  return messages.some((message) => {
    if (typeof message !== "object" || message === null) return false;
    const { method, params } = message as {
      method?: unknown;
      params?: unknown;
    };
    return (
      method === "tools/call" &&
      typeof params === "object" &&
      params !== null &&
      (params as { name?: unknown }).name === SAVE_TOOL
    );
  });
}

/**
 * Reads the body of a request that may not save, to see if it tries to.
 *
 * This has to happen before the MCP library sees the request. A read-only
 * server has no `save_snippet`, so the library would answer a call to it
 * with a JSON-RPC error inside a `200`, and the spec asks for a `403`.
 *
 * A request's body can be read only once, so this reads a copy (`clone()`)
 * and the library still gets the original, unread. The library could be
 * handed the parsed body instead (its `parsedBody` option), but then a body
 * that's too big or isn't JSON would need answering here, in copies of the
 * library's own errors. This way, anything this can't read is passed on
 * untouched, and the library answers it as it always has. The copy is read
 * with the library's own reader, so it stops at the same 4 MB the library
 * does. That reader isn't one of the SDK's documented entry points, only
 * reachable through its `./*` export, so an upgrade that moves it fails the
 * typecheck instead of breaking quietly.
 */
async function asksToSave(req: Request): Promise<boolean> {
  try {
    const body = await readRequestBody(req.clone());
    return !body.tooLarge && callsSave(JSON.parse(body.text));
  } catch {
    return false;
  }
}

/**
 * The `403` for an app that tried to save with a token or connection that
 * can only search and read (docs/adr/0099, decision 3). It shouldn't happen,
 * since the app was never offered the tool, but an app can still be working
 * from a list of tools it got before its token or connection was replaced.
 *
 * A personal token's has no `WWW-Authenticate` header. For an app, that
 * header is an invitation to ask for more access on the Allow page. Someone
 * who made a token read-only on purpose would be asked to connect a second
 * way (docs/adr/0102, decision 3).
 */
function saveRefused(deps: McpDeps, kind: TokenSignIn["kind"]): Response {
  if (kind === "personal") {
    return apiError(
      403,
      "This token was made without saving. To save, make a new one on snippr.dev/connect with saving on, and put it in the app's settings in place of this one.",
    );
  }
  return apiError(
    403,
    "This app was connected without saving. To let it save, disconnect it on snippr.dev/connect and connect it again with saving on.",
    { "WWW-Authenticate": insufficientScopeChallenge(deps.oauthServer()) },
  );
}

/**
 * The `401` for a request with no token, or one that doesn't work. Its
 * `WWW-Authenticate` header is where discovery starts: it tells an app where
 * to read how to connect (src/lib/oauth-metadata.ts, docs/adr/0093). A
 * client that sent a personal token ignores that and shows the message.
 *
 * The message depends on the kind of token, and only the message: the status
 * and the header are the same for every bad one, since `invalid_token` covers
 * them all (RFC 6750, 3.1). A personal one that fails was revoked or mistyped,
 * so the fix is a new one. One that stopped from going unused is told so,
 * because its setup used to work and nobody broke it (docs/adr/0104,
 * decision 5). An app's access token runs out every hour and is refreshed,
 * and one whose app was disconnected needs connecting again, so a new personal
 * token is the wrong advice there. The same goes for a refresh token sent here
 * by mistake.
 */
function refused(deps: McpDeps, req: Request, reason: SignInRefusal): Response {
  const token = bearerToken(req);
  const fromApp =
    !!token &&
    (token.startsWith(ACCESS_TOKEN_PREFIX) ||
      token.startsWith(REFRESH_TOKEN_PREFIX));
  let message =
    "That token doesn't work. Make a new one on snippr.dev/connect.";
  if (fromApp) {
    message =
      "That access token has run out, or its app was disconnected. Refresh it, or connect the app again.";
  } else if (reason === "unused") {
    message = `That token stopped working because it wasn't used for ${UNUSED_DAYS} days. Make a new one on snippr.dev/connect and put it in this app's settings.`;
  }
  return apiError(401, message, {
    "WWW-Authenticate": bearerChallenge(deps.oauthServer(), {
      tokenSent: token !== null,
    }),
  });
}

/**
 * Saves the last use of the token, or of the app's connection, after the
 * response and at most once an hour (shouldRecordUse). It counts as a use
 * whatever the request asked for, since the token signed in. A failed write
 * is logged and goes no further: a date a little behind matters less than a
 * tool call that failed.
 */
function recordUseLater(
  deps: McpDeps,
  { user, kind, used }: TokenSignIn,
  now: Date,
) {
  if (!shouldRecordUse(used.lastUsedAt, now)) return;
  const record =
    kind === "oauth" ? deps.recordConnectionUse : deps.recordTokenUse;
  deps.afterResponse(async () => {
    try {
      await record(used.id, user.id, now);
    } catch (err) {
      (deps.log ?? console.error)("Couldn't record a token's use:", err);
    }
  });
}

/** The API's functions read a `Request`; this is the one a tool hands them. */
function jsonRequest(body: unknown): Request {
  return new Request("http://snippr.internal/", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/**
 * A Route Handler's answer as a tool result: the JSON on success, the
 * `{ error }` message as an error the model can read and act on.
 */
export async function toToolResult(res: Response): Promise<CallToolResult> {
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    return {
      isError: true,
      content: [{ type: "text", text: errorMessage(json) }],
    };
  }
  return { content: [{ type: "text", text: JSON.stringify(json, null, 2) }] };
}

/**
 * Runs a tool and turns its `Response` into a result. Without this, the
 * SDK would send an exception's own message to the client, which is
 * exactly what `withErrors` exists to prevent (docs/adr/0017).
 */
async function runTool(
  deps: McpDeps,
  work: () => Promise<Response>,
): Promise<CallToolResult> {
  try {
    return await toToolResult(await work());
  } catch (err) {
    return toToolResult(unexpectedError(err, deps.log));
  }
}

/**
 * A fresh server for one request, for whoever signed in. Without `maySave`,
 * `save_snippet` isn't registered, so the app is never offered it
 * (docs/adr/0099, decision 3), and `kind` decides how it's told why.
 */
export function mcpServer(
  deps: McpDeps,
  { user, kind, maySave }: Pick<TokenSignIn, "user" | "kind" | "maySave">,
): McpServer {
  const server = new McpServer(
    { name: "snippr", version: "1.12.0" },
    { instructions: maySave ? INSTRUCTIONS : readOnlyInstructions(kind) },
  );

  server.registerTool(
    "search_snippets",
    {
      title: "Search snippets",
      description: maySave
        ? SEARCH_DESCRIPTION
        : `${SEARCH_DESCRIPTION} ${SAVING_OFF[kind]}`,
      inputSchema: {
        query: z
          .string()
          .describe(
            'What the code does, in plain words, like "debounce a function" or "postgres upsert".',
          ),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ query }) =>
      runTool(deps, () =>
        searchSnippets(deps.search, user, jsonRequest({ query })),
      ),
  );

  server.registerTool(
    "get_snippet",
    {
      title: "Get a snippet",
      description: "Gets one snippet from the user's library by its id.",
      inputSchema: {
        id: z.string().describe("The snippet's id, from search_snippets."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ id }) => runTool(deps, () => getSnippet(deps.snippets, user, id)),
  );

  if (!maySave) return server;

  server.registerTool(
    SAVE_TOOL,
    {
      title: "Save a snippet",
      description:
        "Saves a new snippet to the user's library. Only when the user asks to keep something.",
      // Only describes the fields. The API's own schema checks them, with
      // the same limits and messages as the interface.
      inputSchema: {
        title: z.string().describe("A short name for the snippet."),
        code: z
          .string()
          .describe("The code or prompt, exactly as it should be kept."),
        language: z
          .enum(LANGUAGES)
          .describe(
            'Use "prompt" for a prompt written for an AI, "other" if none fit.',
          ),
        description: z
          .string()
          .optional()
          .describe("One sentence on what it does."),
        tags: z.array(z.string()).optional().describe("A few short tags."),
        folderId: z
          .string()
          .optional()
          .describe("A folder to put it in. Leave out for Unorganized."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (fields) =>
      runTool(deps, () =>
        createSnippet(deps.snippets, user, jsonRequest(fields)),
      ),
  );

  return server;
}
