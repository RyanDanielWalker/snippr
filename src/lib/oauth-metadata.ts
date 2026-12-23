import {
  AUTHORIZE_PATH,
  OAUTH_READ_SCOPE,
  OAUTH_SCOPE,
  RESOURCE_METADATA_PATH,
  TOKEN_PATH,
  type OAuthServer,
} from "@/lib/oauth-server";

/**
 * How an app finds out that Snippr speaks OAuth, and where to go (see
 * docs/adr/0093, "How it fits together"). This is called *discovery*.
 *
 * It takes three steps, and each one points at the next:
 *
 * 1. The app calls `/api/mcp` with no token, and gets a `401` whose
 *    `WWW-Authenticate` header names the first document
 *    (`bearerChallenge`).
 * 2. That document, the *protected resource metadata*, says which server
 *    hands out tokens for `/api/mcp` (`resourceMetadata`).
 * 3. That server's own document, the *authorization server metadata*, lists
 *    its consent page, its token endpoint, and what it supports
 *    (`authorizationServerMetadata`).
 *
 * Both documents are public and the same for everyone, so their routes
 * don't look anyone up. Every address in them comes from NEXTAUTH_URL, never
 * from the request.
 */

/** Where the first document lives, for the `401` to name. */
export function resourceMetadataUrl(server: OAuthServer): string {
  return server.issuer + RESOURCE_METADATA_PATH;
}

/** `GET /.well-known/oauth-protected-resource/api/mcp` (RFC 9728). */
export function resourceMetadata(server: OAuthServer) {
  return {
    // claude.ai checks this equals the address it was given, exactly.
    resource: server.resource,
    // Clients use only the first, and there's only one.
    authorization_servers: [server.issuer],
    scopes_supported: [OAUTH_SCOPE, OAUTH_READ_SCOPE],
    // The token goes in the Authorization header, never in the body or the
    // address.
    bearer_methods_supported: ["header"],
    resource_name: "Snippr",
  };
}

/** `GET /.well-known/oauth-authorization-server` (RFC 8414). */
export function authorizationServerMetadata(server: OAuthServer) {
  return {
    // Must equal the address in `authorization_servers` above, and the
    // `iss` the consent page sends back with a code.
    issuer: server.issuer,
    authorization_endpoint: server.issuer + AUTHORIZE_PATH,
    token_endpoint: server.issuer + TOKEN_PATH,
    scopes_supported: [OAUTH_SCOPE, OAUTH_READ_SCOPE],
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    // Without this, the MCP spec tells clients to stop.
    code_challenge_methods_supported: ["S256"],
    // Public clients only: no secret, no key.
    token_endpoint_auth_methods_supported: ["none"],
    // An app's client id is the address of its own document
    // (src/lib/oauth-clients.ts). No registration endpoint is listed, so
    // apps can't register any other way.
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
}

/**
 * The `WWW-Authenticate` header on `/api/mcp`'s `401`. For example:
 *
 * ```text
 * Bearer resource_metadata="https://snippr.dev/.well-known/oauth-protected-resource/api/mcp", scope="snippets"
 * ```
 *
 * `scope` is what the app should ask for. It names the wider of the two, so
 * the choice about saving is made on the consent page and not by the app
 * (docs/adr/0099, decision 2). A request that sent a token gets
 * `error="invalid_token"` as well, as RFC 6750 asks. One that sent none gets
 * no error code: it hasn't done anything wrong yet.
 */
export function bearerChallenge(
  server: OAuthServer,
  { tokenSent }: { tokenSent: boolean },
): string {
  const params = [
    `resource_metadata="${resourceMetadataUrl(server)}"`,
    `scope="${OAUTH_SCOPE}"`,
  ];
  if (tokenSent) params.push('error="invalid_token"');
  return `Bearer ${params.join(", ")}`;
}

/**
 * The `WWW-Authenticate` header on `/api/mcp`'s `403`, for an app that tried
 * to save on a connection that can only search and read (docs/adr/0099,
 * decision 3). For example:
 *
 * ```text
 * Bearer error="insufficient_scope", scope="snippets", resource_metadata="https://snippr.dev/.well-known/oauth-protected-resource/api/mcp"
 * ```
 *
 * The MCP spec says a server SHOULD name the error and the scope the request
 * needed. It matters for Claude in particular: it asks you for more access
 * (*step-up*) only on a `403` that says `insufficient_scope`, and treats any
 * other `403` as final.
 */
export function insufficientScopeChallenge(server: OAuthServer): string {
  return [
    'Bearer error="insufficient_scope"',
    `scope="${OAUTH_SCOPE}"`,
    `resource_metadata="${resourceMetadataUrl(server)}"`,
  ].join(", ");
}
