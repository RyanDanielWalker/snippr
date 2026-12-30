# Development guide

How to run Snippr locally, and how changes get from an idea to production.

## Prerequisites

- Node.js 24. `package.json`'s `engines` field names it, and it's the only place the version is written ([0064](./adr/0064-run-on-node-24-named-once-in-package-json-engines.md)). Vercel and CI read it from there. With fnm, run `fnm use` in the repo and it picks the newest Node 24 you have installed. nvm doesn't read `engines`, so run `nvm use 24`. On any other version, `npm install` prints an `EBADENGINE` warning and carries on
- Docker Desktop, for the local database
- A GitHub OAuth app, and optionally a Google OAuth client
- An Anthropic API key

## First-time setup

```bash
git clone https://github.com/RyanDanielWalker/snippr.git
cd snippr
npm install
cp .env.example .env      # then fill in the values below
npm run db:up             # start the local Postgres
npm run db:migrate        # create the tables in it
npm run dev               # http://localhost:3000
```

`npm run db:down` stops the database and keeps its data. `docker compose down -v` deletes the data too, for a clean start.

One more line makes `git blame` skip commits that only reformatted code, the way GitHub already does: `git config blame.ignoreRevsFile .git-blame-ignore-revs`.

## Environment variables

| Variable | What it is | Where to get it |
| --- | --- | --- |
| `DATABASE_URL` | Postgres connection string | Locally, keep the value from `.env.example`, which points at the Docker database. Production's lives only in Vercel: Supabase → **Connect** → **Direct** → **Session pooler** → URI. Use the pooler URL, not the direct one: the direct host is IPv6-only on the free tier. Special characters in the password must be [percent-encoded](https://developer.mozilla.org/en-US/docs/Glossary/Percent-encoding). |
| `NEXTAUTH_SECRET` | Signs and encrypts NextAuth cookies | `openssl rand -base64 32` |
| `NEXTAUTH_URL` | The app's own base URL | `http://localhost:3000` locally, `https://snippr.dev` in production |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | GitHub OAuth app | github.com/settings/developers. Callback URL: `<NEXTAUTH_URL>/api/auth/callback/github` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth client | console.cloud.google.com → APIs & Services → Credentials. Redirect URI: `<NEXTAUTH_URL>/api/auth/callback/google` |
| `ANTHROPIC_API_KEY` | Claude API access for AI search and descriptions | console.anthropic.com → API Keys |

In Vercel, every secret is marked **Sensitive**, which encrypts it so it can't be read back from the dashboard.

## Scripts

| Command | Does |
| --- | --- |
| `npm run dev` | Dev server with hot reload |
| `npm run build` | `prisma generate`, then a production build. On Vercel's production builds, applies pending migrations first |
| `npm run start` | Serve the production build |
| `npm run db:up` | Start the local Postgres in Docker and wait until it's ready |
| `npm run db:down` | Stop it, keeping the data |
| `npm run db:migrate` | Apply migrations to the local database. After editing `prisma/schema.prisma`, also writes the new migration |
| `npm run db:studio` | Browse the database in a local web UI |
| `npm run lint` | ESLint |
| `npm run format` | Format the code with Prettier. Markdown is left alone |
| `npm run format:check` | Fail if any file isn't formatted. CI runs it |
| `npm run typecheck` | TypeScript type check, no output files |
| `npm test` | Run the test suite once (Vitest) |
| `npm run test:watch` | Re-run tests as files change |
| `npm run test:db` | The store, OAuth token endpoint, snippet cap race, AI usage counter, foreign key index, row-level security, provider token, email case index, and null character and lone surrogate tests, against a real Postgres. Resets the `snippr_test` database first |
| `npm run test:e2e` | The end-to-end test in a real browser. Resets the e2e database, builds, and serves on port 3100 first, so it takes a minute or two |
| `npm run test:e2e:browsers` | The same end-to-end tests in WebKit (Safari's engine), then Firefox, in one run against one build. Not in CI. Run it after changing focus, keyboard handling, or layout |
| `npm run e2e:db` | Wipe the e2e database and apply every migration. `test:e2e` runs it for you |
| `npm run readme-images` | Retake the README's screenshots and GIF in `docs/images/`. Builds and serves like `test:e2e` |

## End-to-end tests

`e2e/demo.spec.ts` drives Chromium through a demo: start one, open a card's preview from its title button with the keyboard and check the card isn't a button itself, Tab to a folder's `⋯` and see it, open its menu and close it with Escape, make a folder and delete it from the keyboard with Down and two presses of Delete, add a snippet, search for it, drag it into a folder, move another with Move from the keyboard and back with the mouse, empty Unorganized and drag a snippet back onto its hidden row, open the edit form at 1366x657 and 1366x740 while a toast is up and check Save ends above it, check that a prompt's long lines wrap while code's scroll sideways, archive a snippet with its button and again by dropping it on the hidden Archive row, bring it back from that row each time, check that a folder's armed Delete counts its archived snippet, that the note is the button's description, and that opening the menu again starts at a plain Delete, and check on the way that Tab can't leave the preview or the form ([0019](./adr/0019-end-to-end-tests-with-playwright-on-their-own-database.md)). `e2e/phone.spec.ts` opens a demo at 375px wide and checks that nothing scrolls sideways and the folder drawer opens and closes as a dialog: focus moves into it, the cards behind it are inert, Escape in a folder's menu or while renaming a folder leaves it open, closing it puts focus back on the Folders button, and a tap on the backdrop still closes it. Then it moves a snippet with the card's Move button, which ticks the checklist's first line. Last, it makes a folder in the drawer, opens it, runs an AI search the test answers itself, and deletes the folder from the drawer. It checks the drawer stays open on All snippets with the AI results still up. Its second test deletes a snippet from the preview and undoes it from the toast, deletes it again, checks that the next preview's and edit form's buttons sit above the toast that's still up, deletes another from the edit form and a third from its card, then opens Recently deleted, restores one, deletes one forever, and empties what's left. `e2e/theme.spec.ts` picks 8-bit from the Theme menu, checks the choice survives a reload, and does the same in that theme. Then it switches to Light from the dashboard's header at phone width, checks the code recolored, does the same for Synthwave, and goes back to the default. Its second test signs in a member, whose header holds more than a guest's, and checks it fits a phone in every theme. `e2e/connect.spec.ts` signs in a member without a demo. It makes and revokes tokens from the keyboard and checks where focus lands each time. Then it opens the Connect page in two time zones on either side of the date line and checks a token's dates follow the reader's. One test seeds three tokens, in use, never used, and 95 days unused, and checks that each row says when it stops and that only the last is refused at `/api/mcp`. Another test presses Enter on the saving checkbox, which does nothing, and then in the name field, which makes the token. Its last test seeds two connected apps, disconnects both from the keyboard, checks where focus lands, and checks each app's access token is refused at `/api/mcp` once it's disconnected. `e2e/oauth.spec.ts` plays an app connecting through OAuth, the way Claude Code does ([0093](./adr/0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md)). It starts from nothing but `/api/mcp`'s address: the `401` names the resource metadata, which names the authorization server, whose metadata names the consent page and token endpoint. Then it sends a signed-in member to the consent page, presses Allow, trades the code for tokens, saves a snippet through `/api/mcp`, refreshes, and disconnects the app on the Connect page, after which both of its tokens are refused and the snippet is still on the dashboard. The second test unticks "Let it save new snippets" first ([0099](./adr/0099-close-1-9-2-and-scope-1-10-to-a-read-only-connection.md)). It checks that the token answer says `snippets:read`, that the app is offered no save tool, that a save gets a `403` before and after a refresh, and that the Connect page says the app can't save. The next two press Enter on that checkbox, once with JavaScript on and once with it off, and check that nothing is sent until Allow is pressed. One asks for `snippets:read` and checks there's no checkbox. Another refreshes and then sends the old refresh token again, and checks that this disconnects the app. The rest cover the consent page's other paths: signed out, it goes to the login page with its own address as `returnTo`, and the login page hands that to NextAuth as the address to come back to. Deny sends the app `error=access_denied` and connects nothing, an app on a host Snippr doesn't trust gets an error page, a member with 20 apps gets no Allow, and a demo guest is asked to sign in for real. The app's client document is served by a fake (below). `e2e/palette.spec.ts` signs in a member with two folders and three snippets, one archived, and drives the command palette ([0086](./adr/0086-a-command-palette-and-four-shortcuts-built-on-our-own-hooks.md)). From Backend it opens Debounce, which lives in Frontend, and checks the view moved there with the preview open. It moves the highlight with the arrow keys, opens an archived snippet in Archive, goes to a folder, switches theme, and closes the palette with its own key. Ask AI searches for "debounce" through the real route, which asks the fake Claude (below). The test checks the words land in the search box, the route answered `200`, and only Debounce's card came back. Its second test presses ✦ Generate in Debounce's edit form, checks the fake's sentence fills the description, and saves it onto the card. Its third presses ✦ Generate twice with the answer held back, once to fail and once to succeed, and checks that typing in the description box does nothing until each answer is in, and that Save doesn't either. The first test also presses `/`, `N`, and `?` on the page, and checks they type normally in the search box. `e2e/ime.spec.ts` signs in a member and sends the search box and both folder name inputs the Enter and Escape an IME leaves behind, in Chrome's and Safari's forms. It checks none of them searches, saves, or closes the field, and that a plain Enter still does. Then, at phone width, it checks that an IME's Escape in a folder name leaves the folder drawer open. `e2e/toast-focus.spec.ts` signs in a member, deletes two snippets for two toasts, and dismisses them from the keyboard. Focus goes from the first toast's ✕ to the second's, then back to the card title it was on before. Undo does the same, and its card comes back. `e2e/screen-words.spec.ts` signs in a member with one snippet and an empty folder, opens the folder, and archives the snippet, three times: with a mouse, on a phone, and on a wide touch screen. It checks that the words say "sidebar" or "Folders", and "Drag" or "Move", to match the screen, and with a mouse it narrows the window and checks the empty folder's words change. Every test that starts a demo calls `clearDemoStarts()` from `e2e/demo-starts.ts` first. Starting a demo is limited to 5 an hour per address, and every test comes from the same address. CI retries a failed test once, so without it, two failures in one run would push the count past 5, and the second retry would land on the landing page's "too many demos" message instead of testing again. The helper deletes the `DemoStart` rows, which are where that count lives: one row per hashed address per hour, holding how many demos it started. It uses the same `e2eDatabase` guard as the specs, so it can only reach a local database whose name ends in `_e2e`. The limit itself stays tested in `src/lib/demo.test.ts` ([0090](./adr/0090-close-1-7-1-and-scope-1-7-2-to-testing-what-isnt-tested.md), decision 2). So a new test that needs a demo can start its own: call `clearDemoStarts()` before its first step. The file doesn't end in `.spec.ts`, so Playwright doesn't run it as a test.

```bash
npx playwright install chromium   # once
npm run db:up
npm run test:e2e
```

CI runs Chromium only. `npm run test:e2e:browsers` runs every test in WebKit, the engine behind Safari, and then in Firefox ([0083](./adr/0083-one-helper-for-unavailable-buttons-a-lint-rule-and-a-safari-check.md)). Install the two browsers once with `npx playwright install webkit firefox`. It is one Playwright run: the database is reset once and the app is built once, then every test runs in WebKit and then every test runs in Firefox. A "project" in Playwright is one set of settings to run the tests under, here one browser each, so `playwright.browsers.config.ts` lists two projects, and with one worker Playwright finishes the first before starting the second. Until 1.7.2 it was two runs, one per browser, each with its own reset and build, because both together would start 8 demos against the limit of 5 an hour. Each demo test clears that count first now (`e2e/demo-starts.ts`), so one run is safe. Running every spec twice on one database is safe too: each member spec makes its user with a unique email, and the test that fills the guest AI ceiling empties it again in a `finally`. The whole run, build included, took about a minute and a quarter on a Mac in December 2026. To run one browser only, name its project: `npm run test:e2e:browsers -- --project=webkit`. Two Safari habits shape the tests. Its Tab skips buttons unless a setting is on, so the tests press Option-Tab there (`tabKey`). And it doesn't focus a button you click, so focus checks after a click skip WebKit (`expectFocusedAfterClick`). A run is capped at 20 minutes, 10 for each browser, because headless WebKit once froze after a drag. The same drags in a real Safari on a Mac worked on 2026-12-05, so the freeze looks like a quirk of Playwright's WebKit rather than a Safari bug, and the cap stays in case it happens again.

It runs against `snippr_e2e`, a second database in the same Docker Postgres, and wipes it before every run. Your dev data isn't touched. Set `E2E_DATABASE_URL` to use another database; it has to be local and its name has to end in `_e2e`. It reads `NEXTAUTH_SECRET` from `.env`. No test reaches the real Claude, so no API key is needed: AI search and ✦ Generate reach a fake one, described next. `palette.spec.ts` sends both through the real routes to it, except for one `502` it answers itself to see Generate fail. `ime.spec.ts` and `phone.spec.ts` answer the search route themselves with Playwright's `page.route`, because they test what the page does with an answer, not the search. `demo.spec.ts` fills the demo's daily AI limit first, so the server answers `429` before it asks anyone. Only `npm run readme-images` reaches the real Claude.

The app the tests run talks to a fake Claude instead ([0090](./adr/0090-close-1-7-1-and-scope-1-7-2-to-testing-what-isnt-tested.md), decision 1). `playwright.config.ts` starts two web servers: `scripts/fake-claude.mjs` on port 3101, then the app on 3100. The app gets two variables the real one never has. `ANTHROPIC_BASE_URL` is `http://localhost:3101`. A *base URL* is the address the Anthropic SDK puts in front of every request: normally `https://api.anthropic.com`, so a message goes to `https://api.anthropic.com/v1/messages`. With the variable set, the same request goes to `http://localhost:3101/v1/messages`. The SDK reads the variable itself, so `src/lib/ai.ts` doesn't change, and everything from the route to the SDK runs as it does in production. `ANTHROPIC_API_KEY` is a made-up key. `ai.ts` won't call Claude without one, CI has no real one to give, and a made-up one means the real key in your `.env` is never sent to the fake. Next reads `.env` only for variables that aren't set already, so these two win over a real key there.

The fake answers only `POST /v1/messages`, and tells Snippr's two prompts apart by how they're written:

- **A search prompt** has a `User query: "..."` line and a numbered list of snippets (`searchPrompt` in `src/lib/ai-search.ts`). The fake replies with the numbers of the lines that hold every word of the query, ignoring case, as a JSON array. Each line holds a snippet's title, language, tags, and description, so "debounce" finds a snippet titled Debounce: the reply is `[0]` if it's line 0.
- **A describe prompt** starts "Write a single, concise sentence" for code, or with a `<saved_prompt>` tag for a saved prompt (`src/lib/ai-describe.ts`). The fake always replies "Waits for a pause before running a function.", with the stop reason a finished reply has, so a saved prompt's reply passes the check that turns down replies that aren't a description.
- **Anything else** gets a `500` and a line in the test output, so a prompt the fake doesn't know fails loudly. Every reply tells the SDK not to retry, so the failure comes at once.

A spec that checks the fake's describe sentence imports it from `e2e/fake-claude.ts`, a copy, not from the fake. Playwright loads specs as CommonJS, the older Node module format that loads a file with `require("./x")` rather than `import ... from "./x"`, and the fake uses `import.meta.url` to tell whether it was started as a script, which only an ES module has. Importing it fails with "Cannot use 'import.meta' outside a module". `playwright.config.ts` copies the fake's port for the same reason.

`e2e/oauth.spec.ts` needs a fake of its own: an app to connect. The consent page fetches the app's *client document*, the JSON at its client id that gives its name and return addresses, and refuses any host not on `TRUSTED_CLIENT_HOSTS` in `src/lib/oauth-clients.ts`. Claude Code's real document is on a trusted host, but its return addresses lead back to Claude Code, so a test can't use it. So the spec starts a small server from `e2e/fake-oauth-app.ts` on port 3102. It serves a document for "Test App" at `http://localhost:3102/client.json`, and a page at `/callback` for Allow and Deny to send the browser back to, where the spec reads the code out of the address. A test can make the next few reads of the document fail by setting `fakeAppState.failures`, to see what happens when Snippr can't look an app up. `playwright.config.ts` gives the app one more variable, `OAUTH_TEST_CLIENT_HOST=localhost:3102`, and `testClientHost` adds that host to the trusted list. That's the one place a client id may be plain HTTP. Two guards keep it to a test build: the value has to be `localhost` and a port, and `NEXTAUTH_URL` has to be on `localhost` too. A value that breaks either rule throws, so a mistake shows up as an error page instead of quietly trusting more. Production never sets the variable. Unlike the fake Claude, this one is started by the spec itself in `beforeAll`, since no other spec needs it.

`scripts/fake-claude.test.ts` checks the fake with prompts from the app's own prompt builders, so a change to a prompt that the fake no longer recognizes fails there first. It also sends requests through the real `askClaude`, checks that both copies match the fake, and checks that `npm run readme-images` still gets the real Claude. It lives in `scripts/` and not `e2e/`, because Playwright would pick up a `*.test.ts` under `e2e/` as one of its own tests.

On a failure, `npx playwright show-trace test-results/<test>/trace.zip` replays it step by step.

## README images

The screenshots and GIF in `docs/images/` come from `e2e/readme-images.ts`, which drives the app on the e2e build and database ([0032](./adr/0032-generate-readme-images-from-the-app-with-playwright.md)). Re-run it when the dashboard, the themes, or the Connect page change:

```bash
brew install ffmpeg   # once, for the GIF
npm run db:up
npm run readme-images
```

Each theme in `THEMES` (`src/lib/theme.ts`) other than the default gets a wide shot and a phone shot named after its `data-theme` value, like `synthwave.png` and `phone-synthwave.png`. The default's are `dashboard.png` and `phone.png`. So a new theme gets its images on the next run without touching the script, but `README.md` has to be told to show them. The script picks each theme through the header's Theme menu, the way a visitor would, rather than setting the theme cookie. That way a menu that stops working on a phone breaks the run instead of quietly producing images. `theme-picker.png` is a crop of the menu open: the top right quarter of the dashboard, the same shape as the wide shots, and the script fails if the menu ever falls outside it. `palette.png` is the command palette open over the dashboard with "de" typed, which shows a snippet, two actions, and the Ask AI row without anything cut off ([0086](./adr/0086-a-command-palette-and-four-shortcuts-built-on-our-own-hooks.md)). Every desktop shot, the GIF included, tells the app it's Chrome on a Mac (`MAC_CHROME` in the script), so the header's Jump to button reads "⌘K" like the README on any machine. Without it they'd read "Ctrl K": the app picks the key from the browser's *user agent*, the line of text a browser sends to say what it is, and Playwright's "Desktop Chrome" device, which `playwright.config.ts` uses for every test, claims to be on Windows. The 1.7 images were first taken that way, with "⌘K" in the palette shot and "Ctrl K" in the rest, and were retaken. Phone shots keep their own user agent, since phones get no button. The palette shot is a test of its own, so it can be taken alone: `npm run readme-images -- -g palette`. Each test in the file is a name `-g` can match, and only the matching shots are retaken.

Unlike the end-to-end tests, it calls the real Claude for the AI search shots, so `.env` needs `ANTHROPIC_API_KEY`. `playwright.images.config.ts` replaces the tests' two web servers with the app alone, without the fake's two variables, or the GIF would show the fake's answer. It only checks that each screen loaded, so look at the images before committing them.

## Store tests

`npm test` never touches a database. The Prisma stores in `src/lib/library-store.ts` and `src/lib/token-store.ts` get their own tests, in `*.db.test.ts` files, that run against Postgres, because a fake store can't tell when a real query forgets its `userId` ([0020](./adr/0020-ci-on-github-actions-gating-production-deploys.md)). The AI rate limit's SQL counter (`src/lib/ai-usage.ts`) is tested there too, as are the snippet, folder, and token caps under parallel creates (`src/lib/snippets.db.test.ts`, `src/lib/folders.db.test.ts`, `src/lib/token-store.db.test.ts`, [0025](./adr/0025-serialize-snippet-creates-per-user-with-an-advisory-lock.md)), and so are the null character and half an emoji sent on its own, which the database layer refuses and the schemas turn away with a `400` (`src/lib/unstorable-text.db.test.ts`). So is the migrated schema itself: every foreign key needs an index (`src/lib/foreign-key-indexes.db.test.ts`), so a new relation in `schema.prisma` needs an `@@index` on its column.

```bash
npm run db:up
npm run test:db
```

It wipes and migrates `snippr_test`, a third database in the same Docker Postgres, then runs the tests. Set `TEST_DATABASE_URL` to use another database; it has to be local and its name has to end in `_test`.

## Trying the MCP server locally

The MCP server's tests drive it with the SDK's own client and an in-memory store (`src/lib/mcp.test.ts`), so `npm test` covers the protocol. To try it with a real client, sign in on `localhost:3000`, make a token on `/connect`, and point the client at your machine instead of the URL the page shows:

```bash
claude mcp add --transport http snippr-local http://localhost:3000/api/mcp --header "Authorization: Bearer snippr_..."
```

A token only works on the database it was made in, so a local token does nothing on snippr.dev and the other way round. `claude mcp remove snippr-local` when you're done.

## Listening with a screen reader

A *screen reader* reads the page out loud, for someone who can't see it. Tests check that each button has the right name, but not what a screen reader says when that name changes while you're on it. Only listening tells you that ([0105](./adr/0105-close-1-12-and-scope-1-12-1-to-a-screen-reader-check-and-small-fixes.md)). Do this again after a change to the command palette, to `useConfirmPress`, or to Copy.

These steps are for VoiceOver, the screen reader built into macOS. Go through them once in Safari and once in Chrome, on [snippr.dev](https://snippr.dev). The names come from the demo as it starts, so start a new one in each browser. The keys and the names were tried on 2026-12-30 in Chromium and in WebKit, Safari's engine, without a screen reader.

**Before you start**

- **Turn VoiceOver on and off** with Command-F5. On a keyboard with Touch ID, hold Command and press Touch ID three times quickly.
- **Read along.** The *caption panel* is a box on the screen that shows the words VoiceOver is speaking. Control-Option-Fn-Command-F10 shows or hides it.
- **Hear it again** with Control-Option-Z. Control-Option-Shift-C copies the last thing it said, so you can paste it into your notes. Control pauses the voice.
- **Turn arrow-key Quick Nav off** if the arrow keys jump around the page. It's a VoiceOver mode that takes the arrows for itself. Control-Option-Shift-Q switches it.
- **In Safari, use Option-Tab wherever a step says Tab.** Safari's plain Tab skips buttons.

VoiceOver adds words of its own, like "button". What matters is whether you hear the words in the last column at all, and when.

| | Do this | You should hear |
| --- | --- | --- |
| **1** | Press "Try the demo". On the dashboard, press Command-K | "Jump to a snippet, folder, or action", and maybe the first row, "Debounce" |
| **2** | Press Down | "Find duplicate rows" |
| **3** | Type `retry` | "Retry with backoff", which is now the highlighted row. Silence is worth noting: it means you can't tell what Enter would open |
| **4** | Press Down, then Escape | "Ask AI: retry" |
| **5** | Tab to the first card's Copy and press Enter | "Copied". It goes back to "Copy" after 2 seconds |
| **6** | Tab to "Rename or delete Frontend" in the sidebar, press Enter, then Down | "Rename", then "Delete" |
| **7** | Press Enter once | "Confirm delete", and "Its snippet moves to Unorganized". Note whether you hear both, one, or neither. Then press Escape, which deletes nothing |
| **8** | Tab to Delete on the first card and press Enter. Do the same on the next card | "Moved to Recently deleted", and the name of the card that took its place |
| **9** | Press Command-K, type `recently`, and press Enter. Tab to "Delete forever" and press Enter once | "Confirm delete". It goes back to "Delete forever" after 3 seconds |
| **10** | Press Enter, and Enter again as soon as you've heard "Confirm delete" | "Deleted for good". If the button had already gone back, 3 seconds is too short, so write that down |
| **11** | Tab to Empty, press Enter, and Enter again once you've heard it change | "Confirm empty", then "Recently deleted is empty" |
| **12** | Sign in with your own account, open Connect, and make a token called "Listening test". Press Done, Tab to its Revoke, and press Enter twice as in step 10 | "Confirm revoke Listening test", then "Token revoked. Anything using it is signed out." |

Step 12 also covers Disconnect, which is the same component. **Check the name before the second Enter:** it's your real account, and revoking a token that's in use signs that app out.

For each step, write down what you heard, or that you heard nothing, along with the versions of macOS and the browser.

Last done on 2026-12-30 by Ryan, all 12 steps in both browsers, who reported that it was all good. The Mac had macOS 26.7.3, Safari 27.2, and Chrome 159.0.8154.113.

## CI

`.github/workflows/ci.yml` runs on every push. One job checks formatting, then runs lint, typecheck, and `npm test`. The other starts Postgres, applies the migrations to an empty database with `prisma migrate deploy`, then runs `test:db` and `test:e2e`. A third runs `npm audit --omit=dev` ([0026](./adr/0026-audit-production-dependencies-in-ci.md)). Plain `npm audit` also checks development tools like ESLint and Vitest. It came back empty on 2026-11-18 ([0063](./adr/0063-close-1-2-and-scope-1-2-1-to-dependency-housekeeping.md)). Before that it reported two advisories. `minimatch` sat under `eslint-config-next` and couldn't move to its fixed release until `typescript-eslint` 8.73 accepted it; [0042](./adr/0042-leave-the-minimatch-alert-open-until-lint-tools-can-take-the-fix.md) says why the wait was accepted, and [0043](./adr/0043-dismiss-the-minimatch-alert-as-vulnerable-code-not-used.md) why GitHub's alert for it was dismissed. GitHub withdrew the `picomatch` advisory, so that one went away without an upgrade. CI doesn't run the full audit, so a new advisory in a development tool shows up in GitHub's Dependabot alerts, which cover development tools too, or when someone runs `npm audit` by hand. That's on purpose ([0105](./adr/0105-close-1-12-and-scope-1-12-1-to-a-screen-reader-check-and-small-fixes.md), decision 4): CI would only repeat what Dependabot says, and an advisory with no fix yet would turn every run red. The release steps include a full audit instead. The production audit failed for the first time on 2026-12-01, on the push that shipped 1.7. A critical advisory had been published against `cross-spawn` 7.0.6, which the MCP SDK uses to start a local MCP server as a program, its *stdio client*. The bug only works on Windows, and Snippr only uses the SDK's HTTP server, so it couldn't reach production. The other two jobs passed and Vercel deployed, as [0026](./adr/0026-audit-production-dependencies-in-ci.md) intended. The fix was a lockfile-only move to 7.1.2, which both the SDK's `^7.0.5` and ESLint's `^7.0.6` already allowed. Before taking it, its published code was compared with 7.0.6's: only the Windows escaping changed, with no new dependencies and no install scripts. That's the pattern for the next red audit run: find who depends on the package, see whether the fix fits their version range, and read what the new version changes before taking it. It was used again on 2026-12-05, when Dependabot raised a low advisory (GHSA-3924-r96c-gp9w) against `minimatch` 11.0.9. Only `typescript-eslint` uses that copy, so it never reached production, and the production audit stayed green. Its `^11.0.1` already allowed 11.0.10, so the fix was a lockfile-only move. The new release changes three lines, copying options into an object with no prototype so a `__proto__` key is an ordinary key, and adds no dependency. `npm audit fix` made the move, since this was the only advisory. The production audit went red again on 2026-12-21, on a moderate ReDoS advisory against `semver` 7.8.5 (GHSA-rfgr-cjwv-66j6). *ReDoS* means a crafted input makes a regular expression take a very long time, so one request ties up the server. The production copy came from `next` through `sharp`, which only hands `semver` fixed values such as its own image library's version, so nothing a visitor sends could reach it. `sharp`'s `^7.8.5` already allowed 7.8.6, which replaces the slow regular expression with a hand-written scanner in one new file, with no new dependencies and no install scripts. `npm audit fix` also moved two development-only copies: 6.3.1 to 6.3.2, the same fix on the older line, and `is-bun-module`'s 7.7.4 to 7.8.6, which also brings 7.8's new `truncate` function and stricter parsing. Lint and the unit tests passed on the new lockfile. `minimatch` came up again on 2026-12-30 (GHSA-p9q2-3w37-w9wr, moderate): a crafted file pattern could freeze it for seconds. It's the same copy as before, under `typescript-eslint`, and the only patterns it sees come from our own config, so the production audit stayed green and the 1.12 release didn't wait for it. `npm audit fix` moved three development-only packages in the lockfile: `minimatch` 11.0.10 to 11.0.31, `brace-expansion` 5.0.13 to 5.1.6, and `@isaacs/nonrecursive-glob-match` 1.1.0 to 1.1.14. The changes are limits on slow patterns, speedups, and fixes to what unusual patterns match, with no new packages and no install scripts. Lint gave identical output on the same 261 files before and after. `npm audit fix` takes the newest version that fits, not the first fixed one, so check what it installed against what you read. Here the fix was in 11.0.25, 11.0.29 had been read, and 11.0.31 is what arrived. If the end-to-end test fails, the run's **Artifacts** section has a `playwright-trace` to download and open with `npx playwright show-trace`.

Vercel's Deployment Checks hold a production deploy until the first two jobs pass, so a red run there means the previous code stays live. That doesn't cover a migration, which has already run by then, so those go to a branch first (see "Changing the schema"). Fix it and push again, or, if it's urgent and the failure is the test's fault, promote the build by hand in Vercel.

The audit isn't one of the checks. When it goes red, an advisory was published against a production dependency since the last push. Production still deploys, and the fix is an upgrade.

Vercel finds the checks by the jobs' `name:` in `ci.yml`. Renaming a job means production waits for a check that never reports, so change the name in Vercel's Deployment Checks in the same push.

## Gotchas

- **This is Next.js 16.** It has breaking changes from older versions and from what most tutorials and AI tools assume. When in doubt, check the docs bundled in `node_modules/next/dist/docs/`.
- **`NEXTAUTH_URL` must match the port you're actually on.** If port 3000 is taken, Next.js silently moves to 3001 and OAuth callbacks break. Free the port (`lsof -i :3000`) instead of chasing the mismatch.
- **`dev`, `start`, `db:migrate`, and `db:studio` refuse a database that isn't on your machine.** They check `DATABASE_URL` in the shell and in every `.env` file first ([0015](./adr/0015-local-postgres-in-docker-for-development.md)). If you mean it, say so: `ALLOW_REMOTE_DB=1 npm run db:studio`. The check ignores that variable in `.env`, on purpose. Running `npx prisma ...` directly skips the check, so use the npm scripts.
- **`docker: unknown command: docker compose`** means Docker Desktop's command-line plugins aren't linked. Docker Desktop installs them; its Settings → Advanced page controls where. Reinstalling the CLI tools from there fixes it.
- **"Try the demo" works locally.** Each IP can start 5 demos an hour, and if the dev server doesn't pass an IP, every local request shares one bucket. The same goes for guests' AI: all local guests count as one address, and share 100 AI calls a day ([0047](./adr/0047-give-each-address-a-share-of-the-demo-ai-ceiling.md)). Members aren't affected. `docker compose down -v` resets it along with everything else.
- **To see the demo's "used up its AI for today" message locally,** set today's count to the ceiling, then try AI search as a demo guest. It never reaches Claude, so it costs nothing: `docker compose exec -T postgres psql -U snippr -d snippr -c "INSERT INTO \"GuestAiDay\" (day, count) VALUES (date_trunc('day', now() at time zone 'utc'), 500) ON CONFLICT (day) DO UPDATE SET count = 500;"`. To get AI back, or to reset the local address's share, run the same command with `DELETE FROM "GuestAiDay"; DELETE FROM "GuestAiAddressDay";` in place of the `INSERT` ([0046](./adr/0046-a-shared-daily-ceiling-on-demo-ai-calls.md)).
- **`bg-gray-800` does nothing.** Tailwind's palette is switched off; style with the tokens in `globals.css` (`bg-surface-raised`, `text-fg-subtle`, `border-line`). A test names any palette class that slips in. A new color means a new token, added to `globals.css` (in `:root` and in every theme's `[data-theme="..."]` block) and `src/lib/theme-tokens.ts` together ([0027](./adr/0027-one-default-identity-and-an-8-bit-theme-on-semantic-tokens.md)). A test fails if a theme's block misses one. If text sits on it, or it sits behind text, add the pairing to the contrast list in `theme-tokens.test.ts` ([0028](./adr/0028-cut-and-keep-as-the-default-identity.md)); it checks every theme. Open **Theme** in the dashboard header to look at a new screen in the other themes ([0078](./adr/0078-a-light-theme-and-a-theme-menu-in-the-header.md)). A new theme takes a block in `globals.css`, a Shiki palette in `SHIKI_THEMES` (`src/lib/highlight.ts`) with its `--shiki-<name>` rule, and an entry in `THEMES` and `THEME_NAMES` (`src/lib/theme.ts`). The type checker catches a theme missing from `SHIKI_THEMES` or `THEME_NAMES`, and the tests pick the rest up from `THEMES`.
- **Await every `.resolves` and `.rejects`.** An assertion like `expect(promise).resolves.toBe(true)` only checks once the promise settles. Without `await` in front, the test can finish before the check runs, and a wrong value would pass unnoticed. Vitest 5 fails a test with an un-awaited one and points at the line ("was not awaited"). Write `await expect(canUseFolder(null, "user-me", findFolder)).resolves.toBe(true)`.
- **Every mock starts each test with no calls recorded.** Vitest 5 clears each `vi.fn()`'s call history before every test (the `clearMocks` setting, now on by default). What the mock returns stays as set. So a mock made once at the top of a file and checked with `expect(findFolder).toHaveBeenCalledTimes(1)` counts only the calls from the current test, not the ones before it.
- **Every test run ends with an "Isolate" hint** saying the tests would start faster with `isolate: false`. Keep isolation on. It gives each test file its own fresh copy of every module, so state one file leaves in a module (a counter, a cache, a `vi.mock` replacement) can't reach another file's tests. The hint puts the saving at under half a second.
- **Change the lockfile with the same npm CI uses, or CI can refuse it.** `engines` says `24.x`, so CI takes the newest Node 24 each run, and with it the newest npm that ships with Node 24. A machine that installed Node 24 months ago has an older npm. Newer npm checks the lockfile more strictly. On 2026-11-18 the Vitest 5 commit's lockfile was written by an older npm. It left out two packages that Vite's build tool needs only on WebAssembly platforms. Older npm installed from it fine, but CI's npm 11.19.1 stopped at `npm ci` with "Missing: @emnapi/core@2.0.0-beta.2 from lock file", and no test ran. Before an `npm install`, `npm update`, or `npm audit fix` that you'll commit, run `fnm install 24` so your Node 24 is the newest, then `fnm use`. To check a lockfile against a particular npm without changing your setup, copy `package.json` and `package-lock.json` into an empty folder and run `npx -y npm@<version> ci --ignore-scripts` there. A CI log names its npm under "Environment details" in the `setup-node` step. Nothing in the repo enforces this. CI catching it, and the Deployment Checks holding the deploy, was judged enough ([0066](./adr/0066-catch-a-lockfile-from-an-older-npm-in-ci-not-before.md)).
- **`db:migrate` saying a migration "was modified after it was applied" and offering to reset the database** means the file changed after your local database ran it. The reset would wipe your local data, so answer no. On 2026-11-18 the cause was a header comment added to `20261112170936_archive_snippets` two minutes after it was applied locally. Prisma stores a checksum (a fingerprint of the file's exact text) when it applies a migration, so even a comment counts as a change. First check with `git log -p` on the file that only comments changed. If so, tell Prisma the file is fine by storing its new checksum: `shasum -a 256 prisma/migrations/<name>/migration.sql`, then `docker compose exec -T postgres psql -U snippr -d snippr -c "UPDATE _prisma_migrations SET checksum='<hash>' WHERE migration_name='<name>';"`. Production applies migrations with `migrate deploy`, which doesn't make this check, so it was never affected. To avoid it, add comments to a migration before running `db:migrate`, or with `--create-only` first.
- **`db:migrate` needs a terminal.** Prisma refuses to run `migrate dev` without one ("the environment is non-interactive"). Claude's shell isn't one, so it runs `script -q /dev/null npm run db:migrate -- --name <name> < /dev/null`. `script` gives the command a pretend terminal, and the local-database check still runs first. The `< /dev/null` matters when the shell's input is a socket rather than a terminal, as Claude's was on 2026-12-06: without it, `script` stops at once with "tcgetattr/ioctl: Operation not supported on socket" and nothing runs.
- **`firebase-messaging-sw.js` 404s in the terminal** come from a browser extension, not from Snippr. Ignore them.

## How work gets done

### The loop

Work happens directly on `main` in a local clone. Changes are committed in small steps as they're made. Nothing is pushed until the owner has reviewed it.

1. **Make the change** on local `main`, committing as you go.
2. **Review before pushing.** `git log origin/main..HEAD` lists what's about to go out; `git show <hash>` shows any one commit in full.
3. **Push.** `git push` sends it to GitHub, and Vercel deploys `main` to snippr.dev within a minute or two.

Because a push to `main` *is* a production deploy, the review in step 2 is the safety check. For anything risky, test it locally with `npm run build && npm run start` first, since that's closer to production than `npm run dev`.

Claude never pushes, and `.claude/settings.json` backs that up. A *deny rule* is a setting that refuses a command before it runs, whatever Claude decides: `Bash(git push *)` means Claude Code refuses any `git push`. The same file refuses reads of `.env`, and pre-approves the read-only git commands and the checks so they don't stop to ask. It only binds Claude. Ryan pushes from his own terminal as usual ([0034](./adr/0034-block-git-push-and-env-reads-with-permission-rules.md)).

The same file turns off the lines Claude Code adds to commits and pull requests by default: the `Co-Authored-By: Claude` trailer, the "Generated with Claude Code" footer, and the session link. Commits show Ryan as the only author, and the README credits Claude Code once instead ([0054](./adr/0054-credit-claude-in-the-readme-not-on-every-commit.md)).

### Working with Claude

Ryan learns by building with Claude, reading these docs, and studying on his own ([0033](./adr/0033-write-docs-to-learn-from-and-leave-nothing-for-ryan.md)). So:

- **Claude finishes the work.** No `TODO(ryan)` markers, exercises, or pieces held for him to write, unless he asks for that in words.
- **New terms get a plain definition and a small example,** in docs, ADRs, and reports.
- **Docs are written to be learned from.** They say what each piece does, why it is that way, and what was weighed against it. Thorough, not padded.
- **`ARCHITECTURE.md` says how current it is.** Its first lines read like "Last reviewed: 2026-12-03 (after ADR 0087)": the day it was last checked, and the newest decision it covers. If the doc describes ADR 0090 but the line still says 0087, a reader can't tell whether the rest of the doc kept up. `/next` moves the line whenever an item changes the doc or adds an ADR (step 5 of `.claude/skills/next/SKILL.md`). That check covers the item's own change and the ADRs since the line's, not the whole doc. A full read against the code happens when an audit finds the doc has drifted, as on 2026-11-19 and 2026-12-03. `/audit` checks the line itself every time.
- **Reports open with a "Needs you" block,** so nothing he has to do or decide gets buried. The format is in `.claude/skills/next/SKILL.md`, step 8.
- **The repo carries the context, not the chat.** Sessions get cleared between tasks. A decision made in a conversation isn't finished until it's in an ADR or the roadmap.

### Commits

Small and frequent, using [Conventional Commits](https://www.conventionalcommits.org/):

| Type | For |
| --- | --- |
| `feat` | New user-facing behavior |
| `fix` | Bug fixes |
| `docs` | Documentation only |
| `refactor` | Code changes that don't change behavior |
| `test` | Adding or fixing tests |
| `chore` | Dependencies, config, tooling |
| `style` | Visual or formatting changes with no logic change |

The subject line says *what* changed. The body, when there is one, says *why*. One logical change per commit, so any single commit can be reviewed, reverted, or explained on its own.

### Changing the schema

Schema changes are migrations: SQL files in `prisma/migrations/`, committed with the code that needs them ([0016](./adr/0016-apply-migrations-in-the-production-build.md)).

1. Edit `prisma/schema.prisma`.
2. `npm run db:migrate`. Prisma asks for a name, writes `prisma/migrations/<timestamp>_<name>/migration.sql`, and applies it to the local database.
3. Read the SQL. It's what production will run.
4. Commit the schema and the migration together.

**A new table also needs row-level security.** Prisma won't write this line, so add it to the migration yourself: `ALTER TABLE "Thing" ENABLE ROW LEVEL SECURITY;`. It makes Postgres refuse every role except the table's owner, which is how the app connects, so Supabase's public Data API can't reach the table even if it's turned on. `npm run test:db` fails until the line is there ([0037](./adr/0037-turn-on-row-level-security-with-no-policies.md)).

**Some database rules only exist as hand-written SQL.** Prisma 5's schema can't describe an index on an expression, such as the unique index on `lower(email)` ([0060](./adr/0060-refuse-case-only-duplicate-emails-with-a-unique-index-on-lower-email.md)). For one of those, write the migration yourself with `npm run db:migrate -- --create-only`, which creates an empty migration file without applying it, then add the SQL and run `npm run db:migrate` again. Leave a comment in `schema.prisma` next to the field so a reader of the schema knows the rule exists. Prisma 5 ignores expression indexes when it compares the database with the schema, so it won't try to drop them. If a generated migration ever contains `DROP INDEX "User_lower_email_key"`, that has changed, and the line has to come out.

When the push deploys, the production build runs `prisma migrate deploy` before `next build`. If the migration fails, the build fails and the previous version stays live. Preview builds never migrate.

**Push a migration to a branch first.** The build, and so the migration, runs before CI finishes. Deployment Checks can hold the new code, but not a database change that has already happened ([0038](./adr/0038-push-commits-with-a-migration-to-a-branch-first.md)). So CI gets to see it where it can't touch production:

```
git push origin HEAD:refs/heads/migration-check
gh run list --branch migration-check --limit 1
git push origin main
git push origin --delete migration-check
```

Run the second line until the run has passed, and only then the third. In a terminal `gh` shows a status symbol, not a word: a green ✓ means it passed, a red X means it failed, and a yellow dot means it's still running. Piped or scripted, the same column reads `success`, `failure`, or `in_progress`. Check that the title is your latest commit's subject, so you're reading the run for what you're about to push. If the output ends in `(END)`, it opened in a pager; press `q` to get the prompt back. Commits with no migration go straight to `main`. Nothing enforces this, so it's on whoever pushes.

**Migrations must work with the code that's already live.** The migration runs first, and the old version keeps serving until the new build is ready. Add first, remove later: new columns are nullable or have a default, and a column or table is dropped only in a later push, after the code stopped using it. Renames are an add and a drop, in that order.

If `db:migrate` says the local database has drifted and offers to reset it, that's a database made with the old `db push`. Saying yes wipes local data only.

### Releasing a version

A *version number* like `1.1.0` has three parts: major, minor, patch. The middle one goes up when features are added and nothing that worked before breaks. A *tag* is a name pinned to one commit, so `v1.1` always means the commit that shipped 1.1, however far `main` moves on. A *GitHub Release* is a page GitHub builds on top of a tag, with a title and notes, shown on the repo's front page.

This is how 1.1 was released ([0041](./adr/0041-give-1-1-a-version-bump-and-a-tag.md), [0050](./adr/0050-publish-1-1-as-a-github-release-with-notes-kept-in-the-repo.md)). Those decisions cover 1.1 only, so a later milestone decides for itself whether to do the same.

1. **One commit moves the version** and adds the notes. `npm version 1.1.0 --no-git-tag-version` changes `package.json` and the lockfile without making a commit or tag of its own. The MCP server's version in `src/lib/mcp.ts` is changed by hand. A test in `src/lib/mcp.test.ts` fails if the two disagree, so a bump can't miss one. The notes go in `docs/releases/v<version>.md`: what a visitor would notice, what was fixed, what changed underneath, with links to the ADRs. Link with full GitHub URLs pinned to the tag (`.../blob/v1.1/docs/adr/...`), because a Release page doesn't resolve relative links. Run the full `npm audit` before this commit, not only `npm audit --omit=dev`. CI runs the second one, which leaves out development tools, so an alert in one of those shows up only after the push. That happened with 1.12. An alert in a development tool doesn't have to hold the release, but it should be a choice.
2. **Push it, and wait** for CI to pass and Vercel to deploy it. A tag means "this is what shipped", so it goes on a commit that did.

   ```
   git push origin main
   gh run list --limit 1
   ```

   Pushing a tag doesn't deploy anything, because Vercel only deploys pushes to `main`. So if steps 3 and 4 run first, the Release describes a version production isn't running yet. That happened with both 1.2 and 1.2.1, each time for a few minutes.
3. **Tag the commit CI ran on, and push the tag.** CI and Vercel run on the newest commit in a push, not on each commit inside it. So if the bump went out with later commits on top, the tag goes on the newest of them, which is the one that was checked and deployed:

   ```
   git tag -a v1.1 <commit> -m "Snippr 1.1"
   git push origin v1.1
   ```

   `-a` makes an annotated tag, which records who tagged it and when. `v1.0` was made the same way.
4. **Publish the Release** from the notes:

   ```
   gh release create v1.1 --title "Snippr 1.1" --notes-file docs/releases/v1.1.md
   ```

   If the Release page is ever edited on GitHub, the file in the repo is the one to trust.

Claude does step 1 and can make the tag in step 3 locally. Pushing the commit and the tag, and publishing the Release, are Ryan's: each one publishes something.

### Decision records

If a change involves a decision that's hard to reverse, not obvious from the code, or a deliberate trade-off, it gets an [ADR](./adr/README.md), committed alongside the change. It's as long as someone who wasn't there needs it to be.

### Definition of done

A change is ready to push when:

- [ ] It works locally, and risky changes have been checked with a production build.
- [ ] `npm run format:check`, `npm run lint`, `npm run typecheck`, and `npm test` pass. Changes to the dashboard, demo, or API also pass `npm run test:e2e`, changes to focus, keyboard handling, or layout also pass `npm run test:e2e:browsers`, and changes to a store, `ai-usage.ts`, `schema.prisma`, or any other file a `*.db.test.ts` imports pass `npm run test:db`. That last part matters because `npm test` skips those files: a change to `signInWithToken` once passed every local check and failed only in CI's store tests. CI runs all of them after the push either way.
- [ ] New API input goes through a schema in `src/lib/schemas.ts` (via `parseBody`), and every record lookup checks ownership.
- [ ] New Route Handlers take the user from the session (`currentUser()`), never from a token. There are four exceptions, each named: `/api/mcp` takes a Bearer token ([0024](./adr/0024-remote-mcp-server-with-personal-access-tokens.md)), `/api/oauth/token` takes a code or refresh token in its body ([0093](./adr/0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md)), and the two OAuth discovery documents under `/.well-known/` take no user at all, since they're public and the same for everyone (0093). The token endpoint also sends OAuth's error shape, so the `withErrors` line below doesn't apply to it ([0096](./adr/0096-disconnect-on-a-second-use-only-when-the-rest-checks-out.md)). The discovery documents are wrapped in `withErrors` like the rest.
- [ ] New Route Handler logic lives in `src/lib` with the database passed in as a store, and has tests for its `401`, `400`, and ownership cases ([0018](./adr/0018-route-handler-logic-in-lib-with-a-store.md)).
- [ ] New Route Handlers are wrapped in `withErrors`, send errors as `{ error }` through `src/lib/api-errors.ts`, and the interface calls them with `callApi` and shows the message: inline if the user can fix it, a toast if it happened out of sight ([0017](./adr/0017-one-error-shape-shown-inline.md), [0021](./adr/0021-hand-rolled-toasts-for-what-happens-out-of-sight.md)).
- [ ] Docs are updated if behavior, setup, or architecture changed.
- [ ] Significant decisions have an ADR.
