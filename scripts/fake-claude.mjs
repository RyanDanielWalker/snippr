// A stand-in for the Anthropic API, for the end-to-end tests only. See ADR
// 0090, decision 1.
//
// The tests run a production build, so they can't hand the app a fake
// `askClaude` the way unit tests do. Instead, Playwright starts this server
// next to the app and points the Anthropic SDK at it with
// ANTHROPIC_BASE_URL. The app doesn't know: `src/lib/ai.ts`, the SDK, its
// timeout and its error handling all run as they do in production, and only
// the far end is fake. Nothing it answers costs anything.
//
// It answers only `POST /v1/messages`, and only the two prompts Snippr
// sends, in a way a test can predict:
//
// - A search prompt (`searchPrompt` in src/lib/ai-search.ts) gets the
//   numbers of the snippet lines that hold every word of the query.
// - A describe prompt (src/lib/ai-describe.ts) gets FAKE_DESCRIPTION.
// - Anything else gets a 500, so a prompt it doesn't know fails loudly
//   instead of passing by accident.
//
// Run it with `node scripts/fake-claude.mjs [port]`. playwright.config.ts
// does that for you. No dependencies, so it starts in a moment.

import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

export const DEFAULT_PORT = 3101;

/** What every describe prompt gets back. It passes `looksLikeDescription`. */
export const FAKE_DESCRIPTION = "Waits for a pause before running a function.";

/**
 * The query on a search prompt's `User query: "..."` line, or null if the
 * prompt has no such line. The match runs to the last quote on the line, so
 * a query with quotes in it comes back whole.
 *
 * @param {string} prompt
 * @returns {string | null}
 */
export function searchQuery(prompt) {
  const line = prompt.match(/^User query: "(.*)"$/m);
  return line ? line[1] : null;
}

/**
 * The numbers of a search prompt's `[n] ...` lines that contain every word
 * of `query`, ignoring case, in the order they appear. A word only has to
 * appear somewhere in the line, so "deb" matches a line with "Debounce" in
 * it. The line includes its labels ("title:", "tags:" and so on), so a query
 * for "title" matches every line.
 *
 * @param {string} prompt
 * @param {string} query
 * @returns {number[]}
 */
export function matchingLines(prompt, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = [];
  for (const [, n, line] of prompt.matchAll(/^\[(\d+)\] (.*)$/gm)) {
    const text = line.toLowerCase();
    if (words.every((word) => text.includes(word))) matches.push(Number(n));
  }
  return matches;
}

/**
 * Whether `prompt` is one of the two describe prompts. Each is told apart by
 * how it starts: code by `describePrompt`'s first words, a saved prompt by
 * `savedPromptMessage`'s opening tag. Checking the start, not the whole
 * text, means code that happens to hold a `User query:` line is still a
 * describe prompt.
 *
 * @param {string} prompt
 * @returns {boolean}
 */
export function isDescribePrompt(prompt) {
  return (
    prompt.startsWith("Write a single, concise sentence") ||
    prompt.startsWith("<saved_prompt>")
  );
}

/**
 * The text of the request's last message. Snippr sends a string, but the
 * API also takes a list of blocks, so both are read.
 *
 * @param {unknown} body
 * @returns {string | null}
 */
function promptOf(body) {
  if (typeof body !== "object" || body === null) return null;
  const messages = /** @type {{ messages?: unknown }} */ (body).messages;
  if (!Array.isArray(messages) || messages.length === 0) return null;
  const content = messages[messages.length - 1]?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter((block) => block?.type === "text")
      .map((block) => block.text)
      .join("");
  }
  return null;
}

let messageCount = 0;

/**
 * A reply in the shape of the real API's Message. `src/lib/ai.ts` reads only
 * `content` and `stop_reason`; the rest is there so the reply has every
 * field the real one has, in case the SDK starts reading one of them.
 *
 * @param {string} text
 * @param {unknown} model
 */
function message(text, model) {
  messageCount += 1;
  return {
    id: `msg_fake_${messageCount}`,
    type: "message",
    role: "assistant",
    model: typeof model === "string" ? model : "fake-claude",
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 0, output_tokens: 0 },
  };
}

/**
 * An error in the shape of the real API's, which the SDK turns into an
 * `APIError` with this status.
 *
 * @param {number} status
 * @param {string} type
 * @param {string} text
 */
function apiError(status, type, text) {
  return { status, body: { type: "error", error: { type, message: text } } };
}

/**
 * What the fake answers to one request. Kept apart from the server so the
 * tests can call it without a network.
 *
 * @param {string | undefined} method
 * @param {string | undefined} url
 * @param {string} rawBody
 * @returns {{ status: number, body: object }}
 */
export function respond(method, url, rawBody) {
  // The SDK may add a query string, so only the path is compared.
  const path = new URL(url ?? "/", "http://fake").pathname;
  if (method !== "POST" || path !== "/v1/messages") {
    return apiError(
      404,
      "not_found_error",
      `The fake Claude only answers POST /v1/messages, not ${method} ${path}.`,
    );
  }

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return apiError(400, "invalid_request_error", "The body isn't JSON.");
  }

  const prompt = promptOf(body);
  if (prompt === null) {
    return apiError(
      400,
      "invalid_request_error",
      "There's no message to read.",
    );
  }

  if (isDescribePrompt(prompt)) {
    return { status: 200, body: message(FAKE_DESCRIPTION, body.model) };
  }

  const query = searchQuery(prompt);
  if (query !== null) {
    const matches = matchingLines(prompt, query);
    return { status: 200, body: message(JSON.stringify(matches), body.model) };
  }

  return apiError(
    500,
    "api_error",
    `The fake Claude doesn't know this prompt. It starts: ${JSON.stringify(prompt.slice(0, 80))}`,
  );
}

/**
 * The HTTP server around `respond`. Every answer carries
 * `x-should-retry: false`, which the SDK obeys, so a 500 fails at once
 * instead of being sent a second time.
 */
export function createFakeClaude() {
  return createServer((req, res) => {
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      const { status, body } = respond(req.method, req.url, raw);
      // Playwright shows a web server's stderr, so a prompt the fake didn't
      // know shows up next to the test that sent it.
      if (status >= 400) console.error(`fake-claude: ${status}`, body);
      res.writeHead(status, {
        "content-type": "application/json",
        "x-should-retry": "false",
      });
      res.end(JSON.stringify(body));
    });
  });
}

// Started as a script, not imported by a test.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const port = Number(process.argv[2] ?? DEFAULT_PORT);
  createFakeClaude().listen(port, () => {
    console.log(`Fake Claude listening on http://localhost:${port}`);
  });
}
