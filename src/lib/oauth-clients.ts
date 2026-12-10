import { OAuthClientMetadataSchema } from "@modelcontextprotocol/sdk/shared/auth.js";
import { z } from "zod";

/**
 * Which apps may ask to connect through OAuth, and where each may be sent
 * back to (see docs/adr/0093, decision 2).
 *
 * An app's client id is a web address, like
 * `https://claude.ai/oauth/claude-code-client-metadata`. The JSON document
 * there gives the app's name and its return addresses. This is called a
 * Client ID Metadata Document, and the rules below come from its draft
 * standard (draft-ietf-oauth-client-id-metadata-document-03) and the MCP
 * authorization spec.
 *
 * Anyone can put any client id in a link to the consent page, so the host is
 * checked before anything is fetched. Snippr only ever contacts hosts on the
 * list, so a stranger can't use it to reach an address of their choosing.
 */

/**
 * Hosts whose documents Snippr trusts. Adding one is a reviewed commit. A
 * host here covers only itself, not its subdomains or other ports.
 *
 * With one host, every app's name on the consent page comes from claude.ai.
 * Before adding a second, make the consent page name the client id's host
 * too, as the draft's section 10.6 recommends. Otherwise a document on the
 * new host could call itself "Claude Code" and nothing on the page would
 * tell the two apart (docs/ARCHITECTURE.md, "Checked against the spec").
 */
export const TRUSTED_CLIENT_HOSTS: readonly string[] = ["claude.ai"];

/** Covers the whole fetch, body included. Someone is waiting on the page. */
export const CLIENT_DOCUMENT_TIMEOUT_MS = 5_000;

/** The draft's recommended limit. Claude Code's document is 317 bytes. */
export const CLIENT_DOCUMENT_MAX_BYTES = 5 * 1024;

/** The consent page puts the name in a sentence. */
export const CLIENT_NAME_MAX = 100;

/** An app that passed every check. */
export type TrustedClient = { id: string; name: string };

/**
 * Why a request was refused:
 *
 * - `invalid-client-id`: not an address a client id can be.
 * - `untrusted-host`: a proper client id on a host that isn't on the list.
 * - `unreachable`: no whole answer came back. Trying again may work.
 * - `invalid-document`: an answer came back that Snippr can't accept.
 * - `invalid-redirect-uri`: the app is fine, but the return address isn't one
 *   of its own.
 *
 * None of these may redirect back to the app. The return address is only
 * known to be safe once everything has passed.
 */
export type ClientRefusal =
  | "invalid-client-id"
  | "untrusted-host"
  | "unreachable"
  | "invalid-document"
  | "invalid-redirect-uri";

export type ClientCheck =
  { ok: true; client: TrustedClient } | { ok: false; reason: ClientRefusal };

export type ClientDeps = {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  log?: (...args: unknown[]) => void;
  timeoutMs?: number;
  /** The end-to-end build's fake app, from `testClientHost`. Never set in production. */
  testClientHost?: string;
};

/**
 * One more trusted host, for the end-to-end tests only (docs/adr/0093,
 * "Tests"). They run a real build, so the consent page has to fetch a real
 * client document, and claude.ai's can't be used: its return addresses lead
 * to Claude Code or claude.ai, not to the test. So the test serves its own
 * at `http://localhost:<port>`, and playwright.config.ts names that host in
 * OAUTH_TEST_CLIENT_HOST.
 *
 * Client ids must be HTTPS, so this is the one place plain HTTP gets
 * through. Two guards keep it to a test build: the value must be `localhost`
 * and a port, and Snippr itself must be running on localhost, which
 * NEXTAUTH_URL says. A value that breaks either rule is a mistake in the
 * configuration, so it throws instead of being ignored.
 */
export function testClientHost(env: {
  OAUTH_TEST_CLIENT_HOST?: string;
  NEXTAUTH_URL?: string;
}): string | undefined {
  const host = env.OAUTH_TEST_CLIENT_HOST;
  if (!host) return undefined;
  if (!/^localhost:\d+$/.test(host)) {
    throw new Error("OAUTH_TEST_CLIENT_HOST must be localhost and a port");
  }
  const self = env.NEXTAUTH_URL;
  if (!self || !URL.canParse(self) || new URL(self).hostname !== "localhost") {
    throw new Error("OAUTH_TEST_CLIENT_HOST is only for a build on localhost");
  }
  return host;
}

/** Stops a check, with the reason for the page and the detail for the log. */
class Refused extends Error {
  constructor(
    readonly reason: ClientRefusal,
    readonly detail: string,
  ) {
    super(detail);
  }
}

/**
 * Checks that a client id names a trusted app, and that the return address is
 * one of that app's. A refusal is logged with the client id, which is how a
 * host missing from the list gets noticed.
 */
export async function checkClient(
  deps: ClientDeps,
  clientId: string,
  redirectUri: string,
): Promise<ClientCheck> {
  try {
    checkClientId(clientId, deps.testClientHost);
    const document = parseDocument(await fetchDocument(deps, clientId));
    checkDocument(document, clientId);
    checkRedirectUri(document.redirect_uris, redirectUri);
    return { ok: true, client: { id: clientId, name: document.client_name } };
  } catch (err) {
    if (!(err instanceof Refused)) throw err;
    // Both addresses can be anything a stranger typed. Inside an object,
    // console.error escapes line breaks, so neither can fake a log line.
    (deps.log ?? console.error)("Refused an OAuth client:", {
      reason: err.reason,
      detail: err.detail,
      clientId: clientId.slice(0, 300),
      redirectUri: redirectUri.slice(0, 300),
    });
    return { ok: false, reason: err.reason };
  }
}

function checkClientId(clientId: string, testHost?: string): void {
  const refuse = (detail: string) => new Refused("invalid-client-id", detail);

  if (!URL.canParse(clientId)) throw refuse("not a URL");
  const url = new URL(clientId);
  // Only on the end-to-end build: see testClientHost.
  const onTestHost =
    testHost !== undefined && url.protocol === "http:" && url.host === testHost;
  if (url.protocol !== "https:" && !onTestHost) throw refuse("not https");
  if (url.username || url.password) throw refuse("has a username or password");
  if (clientId.includes("#")) throw refuse("has a fragment");
  if (url.pathname === "/") throw refuse("has no path");
  // `new URL` tidies what it reads: it resolves `/../`, lowercases the host,
  // and drops `:443` and stray spaces. Client ids are compared as plain
  // strings, so one that isn't already tidy could be a second spelling of
  // the same address.
  if (url.href !== clientId) throw refuse("not in its normal form");

  // `host` includes a port, unless it's the usual 443.
  if (!TRUSTED_CLIENT_HOSTS.includes(url.host) && !onTestHost) {
    throw new Refused("untrusted-host", `${url.host} is not on the list`);
  }
}

/** The document's text, or a refusal if it's late, too big, or not JSON. */
async function fetchDocument(
  deps: ClientDeps,
  clientId: string,
): Promise<string> {
  try {
    const res = await deps.fetch(clientId, {
      headers: { Accept: "application/json", "User-Agent": "snippr" },
      // A redirect could lead off the list, so it's never followed. It comes
      // back as its own 3xx answer, which the status check refuses.
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(deps.timeoutMs ?? CLIENT_DOCUMENT_TIMEOUT_MS),
    });

    const problem = responseProblem(res);
    if (problem) {
      // Lets go of the connection without reading the rest.
      await res.body?.cancel();
      throw problem;
    }
    return await readLimited(res);
  } catch (err) {
    if (err instanceof Refused) throw err;
    // No connection, a timeout, or a connection that dropped partway.
    throw new Refused("unreachable", String(err));
  }
}

function responseProblem(res: Response): Refused | null {
  if (res.status !== 200) {
    // A busy or broken server may recover. Any other status is its answer.
    const mayRecover = res.status >= 500 || res.status === 429;
    return new Refused(
      mayRecover ? "unreachable" : "invalid-document",
      `answered ${res.status}`,
    );
  }
  // `application/json`, or a narrower kind like `application/cimd+json`.
  // This also keeps out an ordinary web page on a trusted host.
  const type = res.headers.get("content-type") ?? "";
  if (!/^application\/([\w.-]+\+)?json\s*(;|$)/i.test(type)) {
    return new Refused("invalid-document", `content type is "${type}"`);
  }
  return null;
}

/**
 * Reads the body and stops as soon as it passes the limit. It counts what
 * arrives, because a Content-Length header can be missing or wrong.
 */
async function readLimited(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > CLIENT_DOCUMENT_MAX_BYTES) {
      await reader.cancel();
      throw new Refused("invalid-document", "too big");
    }
    text += decoder.decode(value, { stream: true });
  }
}

/**
 * The SDK's schema, plus what it leaves optional or out. The SDK's was
 * written for the older kind of registration, where a name is optional and
 * the server makes up the id.
 */
const documentSchema = OAuthClientMetadataSchema.extend({
  client_id: z.string(),
  // \p{C} is every invisible or broken character: the null character and
  // half an emoji, which Postgres can't store, and the marks that make text
  // read backwards, which could disguise a name on the consent page.
  client_name: z
    .string()
    .trim()
    .min(1)
    .max(CLIENT_NAME_MAX)
    .refine((name) => !/\p{C}/u.test(name), {
      error: "has an invisible or broken character",
    }),
  token_endpoint_auth_methods_supported: z.array(z.string()).optional(),
});

type ClientDocument = z.output<typeof documentSchema>;

function parseDocument(text: string): ClientDocument {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Refused("invalid-document", "not JSON");
  }
  const result = documentSchema.safeParse(json);
  if (!result.success) {
    const { path, message } = result.error.issues[0];
    throw new Refused("invalid-document", `${path.join(".")}: ${message}`);
  }
  return result.data;
}

function checkDocument(document: ClientDocument, clientId: string): void {
  const refuse = (detail: string) => new Refused("invalid-document", detail);

  // Without this, a document copied to another address would pass as the
  // app it was copied from.
  if (document.client_id !== clientId) {
    throw refuse("its client_id is a different address");
  }

  // Snippr offers one way to connect: a code, traded without a client
  // secret or key ("none"). A document that leaves a field out means the
  // default, which is that same way.
  const {
    token_endpoint_auth_method: method = "none",
    token_endpoint_auth_methods_supported: methods = [method],
    grant_types: grants = ["authorization_code"],
    response_types: responses = ["code"],
  } = document;
  if (!methods.includes("none")) throw refuse("needs client authentication");
  if (!grants.includes("authorization_code")) {
    throw refuse("doesn't use authorization codes");
  }
  if (!responses.includes("code")) throw refuse("doesn't ask for a code");
}

function checkRedirectUri(registered: string[], requested: string): void {
  const refuse = (detail: string) =>
    new Refused("invalid-redirect-uri", detail);

  const wanted = withoutLoopbackPort(requested);
  if (!registered.some((uri) => withoutLoopbackPort(uri) === wanted)) {
    throw refuse("not in the client's document");
  }

  // The port was ignored above, so one that can't exist, like 99999, gets
  // this far.
  if (!URL.canParse(requested)) throw refuse("not a URL");
  const { protocol } = new URL(requested);
  if (protocol !== "https:" && !isLoopback(requested)) {
    throw refuse("neither https nor this computer");
  }
  if (requested.includes("#")) throw refuse("has a fragment");
}

// The slash after the port matters. Without it,
// `http://localhost:1@evil.example/callback`, which goes to evil.example,
// would count as localhost.
const LOOPBACK = /^(http:\/\/(?:localhost|127\.0\.0\.1))(?::\d+)?(?=\/)/;

/**
 * Whether an address leads back to the computer the browser is on, which is
 * how a program like Claude Code gets its code.
 */
export function isLoopback(uri: string): boolean {
  return LOOPBACK.test(uri);
}

/**
 * A program on your computer listens on whichever port is free, so it can't
 * list the port ahead of time. `http://localhost:3118/callback` becomes
 * `http://localhost/callback`, and any other address stays as it is.
 */
function withoutLoopbackPort(uri: string): string {
  return uri.replace(LOOPBACK, "$1");
}
