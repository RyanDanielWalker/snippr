# Snippr

A manager for code snippets and AI prompts that you can search by describing what they do. Claude Code and Cursor can search it too.

**[snippr.dev](https://snippr.dev)**. The demo there needs no account and deletes itself after 24 hours.

![The Snippr dashboard: a folder sidebar, a search box with an AI search toggle, and snippet cards with highlighted code](docs/images/dashboard.png)

Snippr is a portfolio project, so the reasoning is part of what's on show. Every significant choice has a [decision record](docs/adr/README.md) saying what else was considered and what it costs, and the [architecture doc](docs/ARCHITECTURE.md) describes how it all fits together today.

## What it does

![AI search finding the Debounce snippet from a plain-English description, then a new Python folder, and a snippet dragged into it](docs/images/demo.gif)

- **AI search.** Turn on ✦ AI search, describe the code, and press Enter. Claude reads your library and returns what matches, even when none of your words are in the snippet. With it off, the box filters by title, tag, and language as you type.
- **AI descriptions.** Paste code, press ✦ Generate, and Claude writes one sentence about what it does.
- **A Format button.** Tidies TypeScript, JavaScript, JSON, CSS, HTML, and SQL in the form, with Prettier and sql-formatter. They download on the first press, and Undo puts the code back.
- **Prompts too.** Save one under the `prompt` language. It stays plain text, long lines wrap, and Claude describes it without following it.
- **Folders.** Drag a card onto a folder, or press Move on the card and pick one. Move works from the keyboard and on a phone, where a finger drag scrolls.
- **An MCP server.** Claude Code, Cursor, and other MCP clients can search, read, and save snippets in your library.
- **A command palette.** ⌘K (Ctrl+K on Windows and Linux) opens a box that jumps to any snippet, folder, or theme, or runs an AI search with what you typed. `/` jumps to search, `N` makes a snippet, and `?` lists the keys.
- **Four themes.** A dark default, a light one, an 8-bit one, and a synthwave one, picked from the Theme menu and remembered between visits.
- **Highlighted code** on every card and in the preview, by Shiki.
- **A demo** in one click, with a small library and a short list of things to try.
- **A phone layout** where the folders move into a drawer and nothing scrolls sideways.

Accounts hold 50 snippets, and the demo holds 10.

### AI search

![AI search results: the query "wait for the user to stop typing before firing a request" found the Debounce snippet](docs/images/ai-search.png)

"Wait for the user to stop typing before firing a request" doesn't share a word with "Debounce: runs a function only after calls have paused for a given delay." Claude gets the query and a numbered list of every snippet's title, language, tags, and description, and answers with the numbers that match. Results come from the whole library, and the heading says so.

### Your snippets in claude.ai, Claude Code, or Cursor

![The Connect page: a new token, blanked out, with the command for Claude Code and the JSON for Cursor, then the token's row, which says when it stops working and that it can search and read but not save, and Claude Code under Connected apps, which can save too](docs/images/connect.png)

Apps that speak OAuth, like claude.ai and Claude Code, need no token. Add `https://snippr.dev/api/mcp` as a connector, press Allow on Snippr's page, and the app shows up under Connected apps. Untick "Let it save new snippets" first and it can only search and read. For the rest, like Cursor, make a token on the Connect page and paste one line into the client. The same checkbox is on that form. A token stops working once it goes 90 days without being used, so a forgotten one doesn't stay a way in. Then ask it for "my debounce snippet" from any project. The server has three tools:

| Tool | Does |
| --- | --- |
| `search_snippets` | AI search over your whole library |
| `get_snippet` | One snippet by id |
| `save_snippet` | Saves a new snippet, with the same limits as the app. Not offered to an app you connected, or a token you made, without saving |

Tokens are stored as hashes and shown once. Each tool calls the same function as the matching API endpoint, so the ownership checks, the snippet cap, and the AI rate limit apply without a second copy of them.

### Command palette

![The command palette open over the dashboard with "de" typed: Debounce highlighted under Snippets, two actions, and an Ask AI row that searches with the same words](docs/images/palette.png)

Press ⌘K (Ctrl+K on Windows and Linux), or Jump to in the header, and type a few letters. It lists the snippets, folders, and actions that match, and Enter goes to the highlighted one. A snippet in another folder opens there, with its preview up. The last row hands what you typed to AI search. It's built on the same focus and dialog code as the rest of the app, with no library, and its matching rules are plain functions with tests ([0086](docs/adr/0086-a-command-palette-and-four-shortcuts-built-on-our-own-hooks.md)).

### Themes

<table>
  <tr>
    <td width="50%"><img src="docs/images/light.png" alt="The dashboard in the light theme: warm paper background, dark ink text, and tangerine buttons"></td>
    <td width="50%"><img src="docs/images/synthwave.png" alt="The dashboard in the synthwave theme: deep purple with a faint grid, hot pink buttons, and a neon glow on the logo"></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/8bit.png" alt="The dashboard in the 8-bit theme: a dot grid, square corners, pixel fonts, and bright Sweetie 16 colors"></td>
    <td width="50%"><img src="docs/images/theme-picker.png" alt="The Theme menu open in the header, listing Default, Light, 8-bit, and Synthwave, each with a swatch of its colors"></td>
  </tr>
</table>

<table>
  <tr>
    <td width="25%"><img src="docs/images/phone.png" alt="The dashboard on a phone in the default theme"></td>
    <td width="25%"><img src="docs/images/phone-light.png" alt="The dashboard on a phone in the light theme"></td>
    <td width="25%"><img src="docs/images/phone-8bit.png" alt="The dashboard on a phone in the 8-bit theme"></td>
    <td width="25%"><img src="docs/images/phone-synthwave.png" alt="The dashboard on a phone in the synthwave theme"></td>
  </tr>
</table>

Every theme is the same components on different values. Components only use tokens named by role (`bg-surface`, `text-fg-muted`), and the light, 8-bit, and synthwave themes are each one block of CSS that overrides them, with their own syntax colors. 8-bit brings its own fonts too, and synthwave a neon glow. The choice is kept in a cookie, so the server sends the right theme with the first byte and nothing flashes.

## How it's built

```mermaid
flowchart LR
    Browser["Browser"]
    Client["MCP client<br/>Claude Code, Cursor"]

    subgraph Vercel["One Next.js app on Vercel"]
        Pages["Pages<br/>rendered on the server"]
        API["Route Handlers<br/>/api/snippets, /api/folders, ..."]
        MCP["MCP server<br/>/api/mcp"]
        Lib["src/lib<br/>ownership, validation, caps, rate limits"]
    end

    DB[("Postgres<br/>Supabase")]
    Claude["Claude Haiku 5.5"]

    Browser --> Pages
    Browser -- "session cookie" --> API
    Client -- "Bearer token" --> MCP
    API --> Lib
    MCP --> Lib
    Pages -- "Prisma" --> DB
    Lib -- "Prisma" --> DB
    Lib --> Claude
```

The parts most worth reading, each with the decision record behind it:

- **Every query is scoped to its user.** Each endpoint resolves the user first (`401` without one), checks ownership of every record it touches by id (`403`), and puts `userId` in the `where` clause of every read and write. Three OAuth routes have no signed-in user, on purpose. At the token endpoint, the code or refresh token in the body is the proof, and the user comes from the row it matches. The two discovery documents are public, the same for everyone, and read no one's data ([0093](docs/adr/0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md)). The rules live in `src/lib`, tested against an in-memory store with two users, and the database side is tested against a real Postgres, so a query that forgets `userId` fails ([0018](docs/adr/0018-route-handler-logic-in-lib-with-a-store.md), [0020](docs/adr/0020-ci-on-github-actions-gating-production-deploys.md)).
- **The MCP server reuses the API.** It's a route in the same app, signed in with personal access tokens, and stateless, so it runs on Vercel's functions ([0024](docs/adr/0024-remote-mcp-server-with-personal-access-tokens.md)). An app that speaks OAuth can connect without a token: it finds Snippr's consent page from the server's `401`, and you press Allow ([0093](docs/adr/0093-close-1-8-and-scope-1-9-to-oauth-for-mcp-clients.md)). You choose there whether it may save, and the server enforces it: a read-only app isn't offered the save tool, and gets a `403` if it calls it anyway ([0099](docs/adr/0099-close-1-9-2-and-scope-1-10-to-a-read-only-connection.md)).
- **Claude is called from one module.** Haiku 5.5 for both features, a 15-second timeout, one retry, and a `502` when it fails. Features take that call as an argument, so their tests use a fake Claude. Each user gets 30 calls an hour per feature, counted in Postgres ([0023](docs/adr/0023-one-ai-module-on-claude-haiku.md), [0011](docs/adr/0011-rate-limit-ai-endpoints-in-postgres.md)).
- **The demo is a real user that expires.** "Try the demo" creates a guest with a seeded library and a 24-hour session, limited to 5 starts an hour per IP. Expired guests are deleted when the next demo starts, so there's no scheduled job ([0012](docs/adr/0012-demo-mode-as-expiring-guest-users.md)).
- **The demo's AI has a daily budget.** Each guest gets 10 AI calls an hour per feature. On top of that, all guests together share 500 calls a UTC day, and one IP address can use at most 100 of them. That puts the demo's worst case at about $0.50 a day, and a guest who runs into either daily limit is told roughly when the AI is back ([0046](docs/adr/0046-a-shared-daily-ceiling-on-demo-ai-calls.md), [0047](docs/adr/0047-give-each-address-a-share-of-the-demo-ai-ceiling.md)).
- **Caps hold under parallel requests.** Creating a snippet, folder, or token, or pressing Allow for a new app, counts and inserts under a per-user Postgres advisory lock, so a burst of requests can't get past a cap. Database tests fire 20 creates at once at each of the first three, and 10 presses of Allow at a limit of 3 ([0025](docs/adr/0025-serialize-snippet-creates-per-user-with-an-advisory-lock.md), [0095](docs/adr/0095-cap-connected-apps-at-20-and-refuse-at-the-limit.md)).
- **Schema and code can't deploy out of order.** Production builds apply migrations before `next build`, and Vercel holds each deploy until CI passes: lint, types, unit tests, migrations on an empty Postgres, the database tests, and the end-to-end tests ([0016](docs/adr/0016-apply-migrations-in-the-production-build.md), [0020](docs/adr/0020-ci-on-github-actions-gating-production-deploys.md)).
- **Local development can't reach production.** The scripts that connect refuse a database that isn't on your machine ([0015](docs/adr/0015-local-postgres-in-docker-for-development.md)).
- **The themes are checked, not eyeballed.** A test checks every text and background pairing against WCAG AA in every theme, and another fails on any form field or button without an accessible name ([0027](docs/adr/0027-one-default-identity-and-an-8-bit-theme-on-semantic-tokens.md), [0029](docs/adr/0029-remember-the-theme-in-a-cookie-and-highlight-code-in-both.md)).

The screenshots above are taken by a script against the real app, so they can be retaken whenever the interface changes ([0032](docs/adr/0032-generate-readme-images-from-the-app-with-playwright.md)).

Snippr is built with [Claude Code](https://claude.com/claude-code). Commits before 2026-11-12 name Claude as a co-author. Later ones don't, because this sentence says it once ([0054](docs/adr/0054-credit-claude-in-the-readme-not-on-every-commit.md)).

### Stack

- **App:** Next.js 16 (App Router), React 19, TypeScript
- **Styling:** Tailwind CSS v4 on CSS-variable design tokens
- **Data:** Postgres on Supabase, through Prisma 5
- **Auth:** NextAuth v4 with GitHub and Google, database sessions
- **AI:** Anthropic SDK, Claude Haiku 5.5
- **MCP:** the official TypeScript SDK
- **Also:** zod for request bodies, Shiki for highlighting, dnd-kit for drag and drop, Prettier and sql-formatter for the Format button
- **Tests:** Vitest for units and the database, Playwright end to end
- **Shipping:** GitHub Actions, then Vercel

## Run it locally

You need Node.js 24, Docker Desktop, a GitHub OAuth app, and an Anthropic API key. Google sign-in is optional.

```bash
git clone https://github.com/RyanDanielWalker/snippr.git
cd snippr
npm install
cp .env.example .env      # then fill it in
npm run db:up             # Postgres in Docker
npm run db:migrate        # create the tables
npm run dev               # http://localhost:3000
```

The [development guide](docs/DEVELOPMENT.md) explains each environment variable, the test suites, and how changes ship.

## Documentation

- [Architecture](docs/ARCHITECTURE.md): how the system fits together, with diagrams and a code map
- [Decision records](docs/adr/README.md): why it's built this way, and the trade-offs
- [Development guide](docs/DEVELOPMENT.md): setup, scripts, tests, and the working agreement
- [Roadmap](docs/ROADMAP.md): what's done, what's next, and what's parked
- [Audits](docs/audits/): reviews of the code and the live site, and what each one found

## License

[MIT](LICENSE). The fonts in `assets/fonts` keep their own licenses, the SIL Open Font License, in the files beside them.
