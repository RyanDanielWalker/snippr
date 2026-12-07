import { describe, expect, it } from "vitest";
import { loginPath, returnPath } from "./return-path";

describe("returnPath", () => {
  it.each([
    "/oauth/authorize",
    "/oauth/authorize?client_id=https%3A%2F%2Fclaude.ai%2Fx&state=a",
    // What follows the ? is only text to the consent page.
    "/oauth/authorize?next=//evil.example/../",
  ])("goes back to the consent page: %s", (path) => {
    expect(returnPath(path)).toBe(path);
    expect(new URL(path, "https://snippr.dev").origin).toBe(
      "https://snippr.dev",
    );
  });

  it.each([
    undefined,
    "",
    "/",
    "/connect",
    "//evil.example",
    "//evil.example/oauth/authorize",
    "https://evil.example",
    "https://evil.example/oauth/authorize",
    "/\\evil.example",
    "javascript:alert(1)",
    "/oauth/authorize/../dashboard",
    "/oauth/authorize/..//evil.example",
    "/oauth/authorizeX",
    "/oauth/authorize#x",
    "/oauth/authorize\\..\\x",
    " /oauth/authorize",
    "/OAuth/authorize",
  ])("goes to the dashboard instead of %j", (value) => {
    expect(returnPath(value)).toBe("/dashboard");
  });

  it("goes to the dashboard when the address has two", () => {
    expect(returnPath(["/oauth/authorize", "/oauth/authorize"])).toBe(
      "/dashboard",
    );
  });
});

describe("loginPath", () => {
  it("carries the whole path through, its own ? and & included", () => {
    const path = "/oauth/authorize?client_id=a%26b&state=x+y&state=%23";
    const url = new URL(loginPath(path), "https://snippr.dev");
    expect(url.pathname).toBe("/login");
    expect([...url.searchParams.keys()]).toEqual(["returnTo"]);
    expect(returnPath(url.searchParams.get("returnTo")!)).toBe(path);
  });
});
