import { describe, expect, it, vi } from "vitest";
import { disconnectApp } from "./oauth-connections";

const me = { id: "user-me", isGuest: false };
const guest = { id: "user-guest", isGuest: true };

// An in-memory stand-in for the connections table: one each for me, someone
// else, and (though the consent page never lets one exist) a guest. Like
// the real store, disconnect matches on the id and the user together.
function fakeStore() {
  const connections = new Map([
    ["conn-mine", "user-me"],
    ["conn-theirs", "user-other"],
    ["conn-guest", "user-guest"],
  ]);
  return {
    connections,
    disconnect: vi.fn(async (id: string, userId: string) => {
      if (connections.get(id) !== userId) return false;
      return connections.delete(id);
    }),
  };
}

function request(body: unknown): Request {
  return new Request("http://localhost/api/connections", {
    method: "DELETE",
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("disconnectApp", () => {
  it("is 401 without a user, and asks the store nothing", async () => {
    const store = fakeStore();
    const res = await disconnectApp(store, null, request({ id: "conn-mine" }));
    expect(res.status).toBe(401);
    expect(store.disconnect).not.toHaveBeenCalled();
  });

  it("is 400 without an id", async () => {
    const res = await disconnectApp(fakeStore(), me, request({}));
    expect(res.status).toBe(400);
  });

  it("is 400 for a body that isn't JSON", async () => {
    const res = await disconnectApp(fakeStore(), me, request("conn-mine"));
    expect(res.status).toBe(400);
  });

  it("is 403 for someone else's connection, and leaves it alone", async () => {
    const store = fakeStore();
    const res = await disconnectApp(store, me, request({ id: "conn-theirs" }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Connection not found." });
    expect(store.connections.has("conn-theirs")).toBe(true);
  });

  it("is 403 for a connection that doesn't exist", async () => {
    const res = await disconnectApp(fakeStore(), me, request({ id: "nope" }));
    expect(res.status).toBe(403);
  });

  it("is 403 the second time, once it's gone", async () => {
    const store = fakeStore();
    await disconnectApp(store, me, request({ id: "conn-mine" }));
    const res = await disconnectApp(store, me, request({ id: "conn-mine" }));
    expect(res.status).toBe(403);
  });

  it("disconnects the user's own connection", async () => {
    const store = fakeStore();
    const res = await disconnectApp(store, me, request({ id: "conn-mine" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(store.disconnect).toHaveBeenCalledWith("conn-mine", "user-me");
    expect(store.connections.has("conn-mine")).toBe(false);
    expect(store.connections.has("conn-theirs")).toBe(true);
  });

  it("scopes a guest's request to the guest too", async () => {
    const store = fakeStore();
    const res = await disconnectApp(store, guest, request({ id: "conn-mine" }));
    expect(res.status).toBe(403);
    expect(store.connections.has("conn-mine")).toBe(true);
  });
});
