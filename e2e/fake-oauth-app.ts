// A stand-in for an app like Claude Code, for e2e/oauth.spec.ts (ADR 0093,
// "Tests").
//
// An app that connects through OAuth names itself by the address of a JSON
// document, its client id. The consent page fetches that document to learn
// the app's name and where it may send you back to
// (src/lib/oauth-clients.ts). The test build runs the real consent page, so
// it needs a real document to fetch. Claude Code's can't be used: its
// return addresses lead back to Claude Code, not to the test. So the spec
// starts this server, which serves a document of its own and the page the
// app sends you back to.
//
// Plain HTTP on localhost, which production refuses. playwright.config.ts
// names this host in OAUTH_TEST_CLIENT_HOST, which only the test build sets
// (testClientHost in src/lib/oauth-clients.ts).
//
// Not a spec (the name doesn't end in .spec.ts), so Playwright doesn't run
// it as one.

import { createServer, type Server } from "node:http";

export const FAKE_APP_PORT = 3102;

const origin = `http://localhost:${FAKE_APP_PORT}`;

export const FAKE_APP = {
  clientId: `${origin}/client.json`,
  name: "Test App",
  /** Where Allow and Deny send the browser back to. */
  callback: `${origin}/callback`,
};

/** What the consent page reads at the client id. */
const document = {
  client_id: FAKE_APP.clientId,
  client_name: FAKE_APP.name,
  redirect_uris: [FAKE_APP.callback],
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: "none",
};

/**
 * How many of the next reads of the document fail, for a test where Snippr
 * can't look the app up just now. Infinity fails until it's set back to 0.
 */
export const fakeAppState = { failures: 0 };

/** Starts the server. Close it when the spec is done. */
export async function startFakeApp(): Promise<Server> {
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", origin).pathname;
    if (path === "/client.json" && fakeAppState.failures > 0) {
      fakeAppState.failures -= 1;
      res.writeHead(503).end();
    } else if (path === "/client.json") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(document));
    } else if (path === "/callback") {
      // The spec reads the code from the address, not from this page.
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("Back in the app.");
    } else {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    // No host, like scripts/fake-claude.mjs, so it answers on both 127.0.0.1
    // and ::1, whichever "localhost" turns into.
    server.listen(FAKE_APP_PORT, resolve);
  });
  return server;
}
