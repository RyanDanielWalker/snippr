# 0090. Close 1.7.1 and scope 1.7.2 to testing what isn't tested

- **Status:** Accepted
- **Date:** 2026-12-03
- **Related:** `docs/ROADMAP.md`, [2026-12-01 audit](../audits/2026-12-01.md), [2026-10-23 audit](../audits/2026-10-23.md) finding 3, [0012](./0012-demo-mode-as-expiring-guest-users.md), [0019](./0019-end-to-end-tests-with-playwright-on-their-own-database.md), [0023](./0023-one-ai-module-on-claude-haiku.md), [0083](./0083-one-helper-for-unavailable-buttons-a-lint-rule-and-a-safari-check.md), [0087](./0087-close-1-7-and-scope-1-7-1-to-the-december-audits-findings.md)

## In plain English

The next milestone adds tests, not features. It lets the end-to-end tests run AI search and AI descriptions through the real server with a fake Claude, so the part of Snippr nothing tests today gets tested on every push. It stops a flaky test's retry from being refused by the demo limit. And it holds two checks only Ryan can do: dragging a card in a real Safari, and the audit's quiz. Everything that needed deciding is decided here, so the work can start without questions.

## Context

1.7.1 shipped on 2026-12-03 and closed with nothing scoped after it. The quiz came off it at Ryan's word that day ("take it off") and went to Parked.

Claude offered three directions from Parked: testing what isn't tested, things a visitor would notice (touch drag, Python formatting), and semantic search with pgvector. Ryan chose the first on 2026-12-03: "option 1, scope it but do not start it. we will have a fresh start next session with no decisions needing to be made."

Why this one: `docs/ARCHITECTURE.md` calls AI search's missing coverage the most important known limitation. Its handler is unit-tested with a fake Claude, and the browser side is tested with the route answered by the test, but nothing runs a request through the real route on a running server past the rate limits. The 2026-12-01 audit scored Direction as fair after five feature releases in two weeks and suggested a pause on features.

Ryan asked for no decisions left for the next session. So each choice the items would otherwise stop on is made below, with its options. Claude made them. Any of them changes if Ryan says so before the work starts.

## Decisions inside the milestone

### 1. How the end-to-end tests get a fake Claude

The tests run a production build (`npm run build && npm run start`, [0019](./0019-end-to-end-tests-with-playwright-on-their-own-database.md)), so they can't pass a fake `askClaude` in the way unit tests do.

1. **A fake Anthropic API server, pointed at with `ANTHROPIC_BASE_URL`.** A small Node HTTP server in `scripts/fake-claude.mjs`, beside the other end-to-end helpers, answers `POST /v1/messages` the way the real API does. Playwright starts it alongside the app, and the app's environment gets `ANTHROPIC_BASE_URL` set to it and a made-up `ANTHROPIC_API_KEY`. The Anthropic SDK reads `ANTHROPIC_BASE_URL` when it builds its client (`node_modules/@anthropic-ai/sdk/client.js`), so `src/lib/ai.ts` doesn't change. Costs a file of test code. Production code doesn't change at all, and the real client, its timeout, and its error handling all run.
2. **A switch in `src/lib/ai.ts`,** like `FAKE_CLAUDE=1`, that answers from canned text. Less test code. But production code would carry a test-only path, and if the variable were ever set on Vercel, real visitors would get canned answers.
3. **Intercepting the server's outgoing request** with a mocking library. A new dependency, and it runs inside the app's process, which the tests don't control.

**Picked: option 1.** Nothing about production changes, and it tests more of the real path than the others.

How the fake answers, so the tests can predict it:

- **A search prompt** (the one `src/lib/ai-search.ts` builds, with a `User query:` line and a numbered list): it replies with a JSON array of the numbers of the lines that contain every word of the query, ignoring case. "debounce" against a list where line 0 is Debounce replies `[0]`.
- **A describe prompt** (it starts "Write a single, concise sentence" for code, or holds `<saved_prompt>` for a prompt): it replies, with `stop_reason: "end_turn"`, with one fixed sentence, "Waits for a pause before running a function.", so a test can check the description field fills in.
- **Anything else:** an API error with status 500, so a prompt the fake doesn't know fails loudly instead of passing by accident.

`npm run readme-images` must still reach the real Claude, since its screenshot shows a real answer. `playwright.images.config.ts` spreads the base config, `webServer.env` included, so it has to override that without the fake's two variables.

### 2. A flaky test's retry and the demo limit

CI retries a failed test once. Four tests each start a demo, and the limit is 5 demo starts an hour per address ([0012](./0012-demo-mode-as-expiring-guest-users.md)). If two of those tests fail once in the same run, the second retry is refused by the limit, not by whatever made the test fail ([2026-10-23 audit](../audits/2026-10-23.md), finding 3).

1. **Clear the demo-start count before each test that starts a demo.** The tests already open a Prisma client on the end-to-end database (`demo.spec.ts` does to fill the demo's AI ceiling). A shared helper deletes the `DemoStart` rows before the test's first step. Test code only. The limit itself stays unit-tested in `src/lib/demo.ts`'s tests.
2. **A higher limit for the end-to-end build,** through an environment variable the app reads. A test-only switch in production code, the same worry as decision 1's option 2.
3. **Only a sentence in `docs/DEVELOPMENT.md`** explaining the refusal. Cheapest, but it explains the problem instead of removing it.

**Picked: option 1.** With it, `DEVELOPMENT.md`'s advice that new tests share a demo instead of starting their own can go. A new test can start its own.

### 3. Naming, and the release

1. **1.7.2.** A version number's middle part goes up when features are added. Nothing a visitor sees changes in this milestone, so by that rule it's a patch.
2. **1.8,** as Claude labeled the option when offering it. That reads as new features where there are none.

**Picked: 1.7.2.** It ends with a version bump, tag, and GitHub Release like every milestone since 1.1, with notes that say plainly nothing visible changed. If Ryan would rather have 1.8, or no release for a milestone of tests, either is one line to change.

### 4. What stays in Parked

Real OAuth sign-in in the end-to-end tests stays parked: it needs test GitHub and Google accounts, which is Ryan's setup and a bigger question. The Parked item keeps that half and gives up its AI search half to this milestone. Listening to the palette with VoiceOver and NVDA stays parked too. It's a manual check like the Safari one, but it wasn't part of the option Ryan picked.

## Consequences

- **Good:** after this, every push runs AI search and AI descriptions through the real routes, the real client, and the real rate limits. `ARCHITECTURE.md`'s biggest known limitation goes away.
- **Good:** a flaky test gets a real retry, and new tests can start their own demo.
- **Good:** next session starts on the first item with nothing to ask.
- **Bad:** a fake API server is code that has to keep matching what the real API returns. If the SDK starts checking something the fake doesn't send, the tests fail for a reason that isn't Snippr's. The fake answers only the fields `ai.ts` reads, so that's a small surface.
- **Bad:** a milestone with nothing a visitor sees. That was the point of the choice, and the audit's advice.
- **Follow-ups:** the roadmap's 1.7.2 section lists the items. Two are Ryan's: the Safari drag and the quiz.
