/**
 * What Snippr's OAuth server calls itself (see docs/adr/0093, "How it fits
 * together").
 */

/** The one scope: everything the MCP tools do, like a personal token. */
export const OAUTH_SCOPE = "snippets";

export const AUTHORIZE_PATH = "/oauth/authorize";
export const TOKEN_PATH = "/api/oauth/token";

/**
 * Where an app reads which server hands out tokens for /api/mcp (RFC 9728):
 * `/.well-known/oauth-protected-resource` followed by the MCP server's own
 * path, which is how the RFC builds it for a resource that isn't at the
 * root. The second document's address isn't named here: clients build it
 * from the issuer (RFC 8414), so only its route folder spells it out.
 */
export const RESOURCE_METADATA_PATH =
  "/.well-known/oauth-protected-resource/api/mcp";

// Personal tokens start with `snippr_`, and anything can follow. The hyphen
// is what keeps the three kinds apart, so a leaked token says what it is.
export const ACCESS_TOKEN_PREFIX = "snippr-access_";
export const REFRESH_TOKEN_PREFIX = "snippr-refresh_";

export type OAuthServer = {
  /** Who hands out the codes and tokens, like `https://snippr.dev`. */
  issuer: string;
  /** What a token is good for, like `https://snippr.dev/api/mcp`. */
  resource: string;
};

/**
 * Read from NEXTAUTH_URL, never from the request's Host header, which a
 * client can set to anything.
 *
 * The MCP spec says every authorization server endpoint MUST be HTTPS. Every
 * address an app is given comes from here, so this is where that holds: plain
 * HTTP is accepted only for this computer, which is how `npm run dev` and the
 * end-to-end build run. Anything else throws, so a production deploy with an
 * `http://` address fails loudly instead of handing out codes over it.
 */
export function oauthServer(env: { NEXTAUTH_URL?: string }): OAuthServer {
  if (!env.NEXTAUTH_URL) throw new Error("NEXTAUTH_URL is not set");
  const url = new URL(env.NEXTAUTH_URL);
  const onThisComputer = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && onThisComputer)
  ) {
    throw new Error("NEXTAUTH_URL must be https, except on localhost");
  }
  const issuer = url.origin;
  return { issuer, resource: `${issuer}/api/mcp` };
}
