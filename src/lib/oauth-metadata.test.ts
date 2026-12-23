import {
  discoverOAuthServerInfo,
  extractWWWAuthenticateParams,
} from "@modelcontextprotocol/sdk/client/auth.js";
import {
  OAuthMetadataSchema,
  OAuthProtectedResourceMetadataSchema,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import { describe, expect, it } from "vitest";
import {
  authorizationServerMetadata,
  bearerChallenge,
  resourceMetadata,
  resourceMetadataUrl,
} from "./oauth-metadata";
import { oauthServer } from "./oauth-server";

const server = oauthServer({ NEXTAUTH_URL: "https://snippr.dev" });

describe("resourceMetadata", () => {
  it("names /api/mcp and the server that hands out its tokens", () => {
    // `strict` so a misspelled field fails here instead of being ignored.
    const parsed = OAuthProtectedResourceMetadataSchema.strict().parse(
      resourceMetadata(server),
    );
    expect(parsed).toEqual({
      resource: "https://snippr.dev/api/mcp",
      authorization_servers: ["https://snippr.dev"],
      scopes_supported: ["snippets", "snippets:read"],
      bearer_methods_supported: ["header"],
      resource_name: "Snippr",
    });
  });

  it("lives where RFC 9728 puts it for a resource with a path", () => {
    expect(resourceMetadataUrl(server)).toBe(
      "https://snippr.dev/.well-known/oauth-protected-resource/api/mcp",
    );
  });
});

describe("authorizationServerMetadata", () => {
  it("lists the endpoints and what they support", () => {
    const metadata = authorizationServerMetadata(server);
    // Every field the SDK knows is checked against its type. The one it
    // doesn't know, from RFC 9207, is checked below.
    const { authorization_response_iss_parameter_supported, ...known } =
      metadata;
    expect(OAuthMetadataSchema.strict().parse(known)).toEqual({
      issuer: "https://snippr.dev",
      authorization_endpoint: "https://snippr.dev/oauth/authorize",
      token_endpoint: "https://snippr.dev/api/oauth/token",
      scopes_supported: ["snippets", "snippets:read"],
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      client_id_metadata_document_supported: true,
    });
    expect(authorization_response_iss_parameter_supported).toBe(true);
  });

  it("has no registration endpoint, so apps can't register another way", () => {
    expect(authorizationServerMetadata(server)).not.toHaveProperty(
      "registration_endpoint",
    );
  });

  it("names the issuer the resource metadata points to", () => {
    expect(authorizationServerMetadata(server).issuer).toBe(
      resourceMetadata(server).authorization_servers[0],
    );
  });

  it("keeps a local port, for the test build", () => {
    const local = oauthServer({ NEXTAUTH_URL: "http://localhost:3100" });
    expect(authorizationServerMetadata(local).token_endpoint).toBe(
      "http://localhost:3100/api/oauth/token",
    );
  });
});

describe("bearerChallenge", () => {
  // The SDK's own reader, so the header is held to what a client parses.
  const read = (header: string) =>
    extractWWWAuthenticateParams(
      new Response(null, { headers: { "WWW-Authenticate": header } }),
    );

  // Only the wider scope, though there are two: the choice about saving is
  // the user's, on the consent page (docs/adr/0099, decision 2).
  it("points a client with no token at the metadata, with no error", () => {
    const params = read(bearerChallenge(server, { tokenSent: false }));
    expect(params).toEqual({
      resourceMetadataUrl: new URL(resourceMetadataUrl(server)),
      scope: "snippets",
      error: undefined,
    });
  });

  it("says invalid_token when a token was sent", () => {
    const params = read(bearerChallenge(server, { tokenSent: true }));
    expect(params.error).toBe("invalid_token");
    expect(params.resourceMetadataUrl?.href).toBe(resourceMetadataUrl(server));
  });
});

// The whole of discovery, run by the MCP SDK's client code, which is what
// Claude Code is built on. It starts from /api/mcp's address, as a client
// does, and finds both documents at the addresses it builds itself. A fake
// fetch answers those two addresses and nothing else, so a document at the
// wrong path would fail here.
describe("discovery as the SDK's client does it", () => {
  const documents: Record<string, unknown> = {
    [resourceMetadataUrl(server)]: resourceMetadata(server),
    "https://snippr.dev/.well-known/oauth-authorization-server":
      authorizationServerMetadata(server),
  };
  const fetchFn = async (url: string | URL) => {
    const document = documents[String(url)];
    return document
      ? Response.json(document)
      : new Response("Not found", { status: 404 });
  };

  it("finds the token endpoint from /api/mcp's address alone", async () => {
    const info = await discoverOAuthServerInfo(
      new URL("https://snippr.dev/api/mcp"),
      { fetchFn },
    );
    expect(info.authorizationServerUrl).toBe("https://snippr.dev");
    expect(info.resourceMetadata?.resource).toBe("https://snippr.dev/api/mcp");
    expect(info.authorizationServerMetadata?.token_endpoint).toBe(
      "https://snippr.dev/api/oauth/token",
    );
  });

  it("finds them from the 401's resource_metadata too", async () => {
    const info = await discoverOAuthServerInfo(
      new URL("https://snippr.dev/api/mcp"),
      { fetchFn, resourceMetadataUrl: new URL(resourceMetadataUrl(server)) },
    );
    expect(info.authorizationServerMetadata?.authorization_endpoint).toBe(
      "https://snippr.dev/oauth/authorize",
    );
  });
});
