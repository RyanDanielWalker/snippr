import { describe, expect, it } from "vitest";
import { oauthServer, scopeMaySave } from "./oauth-server";

describe("oauthServer", () => {
  it.each(["https://snippr.dev", "https://snippr.dev/"])(
    "names itself the same way for %s",
    (NEXTAUTH_URL) => {
      expect(oauthServer({ NEXTAUTH_URL })).toEqual({
        issuer: "https://snippr.dev",
        resource: "https://snippr.dev/api/mcp",
      });
    },
  );

  it("keeps a local port", () => {
    const server = oauthServer({ NEXTAUTH_URL: "http://localhost:3000" });
    expect(server.resource).toBe("http://localhost:3000/api/mcp");
  });

  // MCP authorization spec, "Communication Security": every authorization
  // server endpoint MUST be served over HTTPS.
  it.each([
    "http://snippr.dev",
    "http://192.168.1.20:3000",
    "ftp://snippr.dev",
  ])("refuses %s, which isn't https or this computer", (NEXTAUTH_URL) => {
    expect(() => oauthServer({ NEXTAUTH_URL })).toThrow("must be https");
  });

  it("allows plain http on this computer, for dev and the test build", () => {
    expect(oauthServer({ NEXTAUTH_URL: "http://127.0.0.1:3000" }).issuer).toBe(
      "http://127.0.0.1:3000",
    );
  });

  it("throws without an address instead of guessing one", () => {
    expect(() => oauthServer({})).toThrow("NEXTAUTH_URL");
  });
});

// docs/adr/0099, decisions 1 and 3: only the wider scope saves, and anything
// unexpected gets the narrower access, never the wider.
describe("scopeMaySave", () => {
  it("lets a connection holding snippets save", () => {
    expect(scopeMaySave("snippets")).toBe(true);
  });

  it.each([
    "snippets:read",
    "",
    "Snippets",
    " snippets",
    "snippets snippets:read",
    "snippets:write",
  ])("doesn't let %j save", (scope) => {
    expect(scopeMaySave(scope)).toBe(false);
  });
});
