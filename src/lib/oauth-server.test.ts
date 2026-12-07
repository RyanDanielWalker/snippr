import { describe, expect, it } from "vitest";
import { oauthServer } from "./oauth-server";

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

  it("throws without an address instead of guessing one", () => {
    expect(() => oauthServer({})).toThrow("NEXTAUTH_URL");
  });
});
