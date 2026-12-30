# 0106. Close 1.12.1 and scope 1.13 to search by meaning

- **Status:** Accepted
- **Date:** 2026-12-30
- **Related:** `docs/ROADMAP.md`, `src/lib/ai-search.ts`, `src/lib/library-store.ts`, `src/lib/mcp.ts`, `prisma/schema.prisma`, [0005](./0005-ai-features-as-synchronous-claude-calls.md), [0013](./0013-snippet-cap-of-50-for-members-and-10-for-guests.md), [0023](./0023-one-ai-module-on-claude-haiku.md), [0038](./0038-push-commits-with-a-migration-to-a-branch-first.md), [0090](./0090-close-1-7-1-and-scope-1-7-2-to-testing-what-isnt-tested.md)

**Who decided what.** Claude recommended stopping for a while after 1.12.1, and named search by meaning as the milestone to pick for learning something new. Ryan picked it on 2026-12-30, to be started in a later session: "scope search by meaning for fresh start next time". Claude laid out the six decisions below, each with its options and a recommendation, and this record was Proposed until Ryan answered. Ryan took all six the same day: "all as recommended".

## In plain English

Today, AI search hands Claude a list of all your snippets and asks which ones match. The other way to do it is with *embeddings*. An embedding is a long list of numbers that stands for what a text means, made so that texts with similar meanings get similar numbers. For example, "wait until typing stops" and a debounce function land close together, though they share no words. You make the numbers once for each snippet. A search then turns your question into numbers and finds the nearest snippets.

This milestone tries that, measures it against today's search, and switches only if it's better.

## Context

1.12.1 closed on 2026-12-30 without a release, because the screen reader check found nothing to fix ([0105](./0105-close-1-12-and-scope-1-12-1-to-a-screen-reader-check-and-small-fixes.md)). The version is still `1.12.0`.

[0005](./0005-ai-features-as-synchronous-claude-calls.md) chose sending the whole list to Claude, and named embeddings as the version that scales. It has been in Parked since.

### What today's search does well and badly

Read in the code on 2026-12-30:

- **It already understands meaning.** Claude matches "wait for the user to stop typing" to Debounce.
- **It can say that nothing matches.** Claude returns an empty list.
- **It never sees the code.** `searchPrompt` in `src/lib/ai-search.ts` sends the title, language, tags, and description. A snippet called "helper" with no description can't be found by what it does.
- **Its cost grows with the library,** which is one reason for the cap of 50 ([0013](./0013-snippet-cap-of-50-for-members-and-10-for-guests.md)). But that was worked out for a model about 30 times the price of today's ([0023](./0023-one-ai-module-on-claude-haiku.md)). A full library is about 2,650 tokens, which now costs about $0.0003 a search.

**So cost is no longer a reason to change.** What's left is that search can't see code, how long it takes, and what there is to learn.

### The cheap fix that has to be beaten

Search could see code without any embeddings: add the start of each snippet's code to the list Claude already gets. The first 1,000 characters of 50 snippets is about 20,000 tokens, or $0.002 a search, with no new provider, no migration, and a few changed lines. It can't send all the code, since 50 snippets at the 20,000-character limit would be about 400,000 tokens.

Claude's guess is that this comes close to embeddings at 50 snippets. It's a guess, which is why decision 1 is to measure.

### Facts about the parts

Read on 2026-12-30:

- **Anthropic has no embedding model.** Its docs point to Voyage AI, and say to compare vendors ([docs](https://platform.claude.com/docs/en/build-with-claude/embeddings)).
- **Voyage AI** belongs to MongoDB, and Anthropic's docs now have you make the key in a MongoDB Atlas account. `voyage-code-4` is made for finding code, and `voyage-4` is the general one. Both give 1,024 numbers per text by default and read up to 32,000 tokens. They cost $0.12 and $0.06 per million tokens, after 200 million free ([prices](https://docs.voyageai.com/docs/pricing)). A full library of ordinary snippets is a few tens of thousands of tokens.
- **Voyage may store what it's sent and train on it unless you opt out.** Opting out needs a payment method on file and an admin of the account ([FAQ](https://docs.voyageai.com/docs/faq)). That page describes Voyage's own endpoint. **Not checked:** whether a key from Atlas follows the same terms.
- **OpenAI** has `text-embedding-3-small` at $0.02 per million tokens ([prices](https://developers.openai.com/api/docs/pricing)). **Not checked:** its data terms.
- **Supabase** can run a small model, `gte-small`, in its own Edge Functions. It handles English only and cuts off texts longer than 512 tokens ([docs](https://supabase.com/docs/guides/functions/ai-models)).
- **pgvector** is a Postgres extension that adds a `vector` column type and a "how far apart" operator, `<=>`. Without an index it checks every row and its answer is exact ([README](https://github.com/pgvector/pgvector)). With 50 rows to a person, an index isn't needed.
- **Prisma has no vector type.** A column marked `Unsupported("vector(1024)")` is created by migrations and left out of the Prisma client ([docs](https://www.prisma.io/docs/orm/prisma-schema/data-model/unsupported-database-features)), so reading and writing it takes raw SQL.

## Decisions inside the milestone

Claude recommended one option in each. Ryan took all six as recommended on 2026-12-30.

### 1. Whether to measure first

1. **Build it and switch.** **Cost:** if it's worse, or no better than the cheap fix, we find out after the work, or never.
2. **Compare first, on made-up snippets, and stop if it doesn't win.** A script runs the same questions through today's search, the cheap fix, and embeddings, and counts how often the right snippet is in the first three, how often a question with no answer gets none, and how long each takes. **Cost:** a session's work before anything a visitor could see, and it may end the milestone early.

**Picked: option 2, as recommended,** with the rule set before the numbers are in. Embeddings go ahead if they find more than today's search does and at least as much as the cheap fix. If the cheap fix does as well, 1.13 becomes the cheap fix. Ryan sees the numbers and makes the call either way.

### 2. Who picks the results

1. **The nearest snippets, closest first, with a cutoff.** No Claude in a search, so it should be faster. **Cost:** something is always nearest, even when nothing fits, so a line has to be drawn: too strict hides good results, too loose shows bad ones.
2. **Embeddings find the closest ten, and Claude picks from those, code included.** Keeps Claude's judgment and its "nothing matches". **Cost:** two calls to two companies for each search, so it's slower than today, and narrowing 50 down to 10 saves little.
3. **Embeddings find the closest ten, and a *reranker* orders them.** That's a model that scores how well each text answers a question, and Voyage sells one. **Cost:** a second model to learn and pay for, and it still needs a cutoff.

**Picked: option 1, as recommended.** It's the only one that could make search faster. The comparison shows whether a cutoff works. If it doesn't, option 2 is the one to fall back to.

### 3. Which provider

1. **Voyage AI.** The one with a model made for code. **Cost:** a new account with a payment method, and the opt-out has to be done before any real snippet is sent.
2. **OpenAI.** Cheap and widely used. **Cost:** a new account too, no model made for code, and its data terms still have to be read.
3. **`gte-small` on Supabase.** No new company sees anyone's code. **Cost:** long snippets get cut off, it's English only, and it means running Edge Functions, a second place where Snippr's code would live.

**Picked: option 1, as recommended,** trying both `voyage-code-4` and `voyage-4` in the comparison. If the opt-out turns out not to cover the kind of key we have, that comes back to Ryan before going further.

### 4. When a snippet's embedding is made

1. **When it's saved.** **Cost:** every way of saving has to do it (the form, MCP, a new demo), a save now depends on another company being up, and existing snippets need a one-time job.
2. **At the next search.** A search first embeds whichever of your snippets have none, or have changed since, in one request. Existing snippets, edits, MCP saves, and a change of model all work the same way, with no job to run. Someone who never uses AI search never has their code sent anywhere. **Cost:** the first search, and the first one after an edit, take longer.

**Picked: option 2, as recommended.**

### 5. What people are told

Today a snippet's code goes to Claude only when you press ✦ Generate. After this, using AI search sends the code of your snippets to the embedding provider, which is new.

1. **A line beside the AI search switch,** something like "AI search sends your snippets to Voyage AI to compare them." Plus the README. **Cost:** a little more text on the dashboard.
2. **The README only.** **Cost:** people who use Snippr don't read its README.

**Picked: option 1, as recommended.** People keep private code in here.

### 6. The cap of 50

[0013](./0013-snippet-cap-of-50-for-members-and-10-for-guests.md) said to revisit it when embeddings arrive.

1. **Leave it.** **Cost:** the clearest benefit of embeddings, that they don't mind a big library, goes unused for now.
2. **Raise it, to 200 say.** **Cost:** the dashboard loads and highlights every snippet at once, so a bigger library makes the page slower, and that's separate work.

**Picked: option 1, as recommended.** Raising it can be its own milestone, starting from how the page loads.

## How it fits together

This is the design if the comparison says go. The details here that no decision covers are Claude's choices, and change if Ryan says so.

- **The numbers get their own table,** `SnippetEmbedding`: the snippet's id, the model, a hash of the text that was embedded, and the vector. A *hash* is a short fingerprint of a text, so a different hash means the snippet changed and needs a new embedding. A separate table keeps the vector out of every other snippet query. It's deleted with its snippet, and has row-level security on, like every table ([0037](./0037-turn-on-row-level-security-with-no-policies.md)).
- **What gets embedded** is the title, language, tags, description, and code, as one text.
- **Every query is scoped by `userId`,** and leaves out archived and deleted snippets, as `listActive` does. It's raw SQL, so `npm run test:db` checks that one person's search can't return another's snippet.
- **One module talks to the provider,** the way `src/lib/ai.ts` does for Claude, with a timeout, and passed in as an argument so tests use a fake. Plain `fetch`, so no new dependency.
- **If the provider is down, search says so** with a `502`, as it does for Claude today.
- **The limits stay:** a search still counts as one AI call ([0011](./0011-rate-limit-ai-endpoints-in-postgres.md)), and the demo's daily ceiling still covers it.
- **MCP's `search_snippets` changes with it,** since both call `searchSnippets`.
- **The end-to-end tests need a fake provider,** beside `scripts/fake-claude.mjs` ([0090](./0090-close-1-7-1-and-scope-1-7-2-to-testing-what-isnt-tested.md)).
- **The version is 1.13.**

**Traps to expect:**

- **The extension lives in different places.** Supabase recommends installing pgvector in a schema called `extensions`, which local Postgres doesn't have. A *schema* is a named folder for tables and types. The migration has to work in both, and in the empty database CI starts from, and raw SQL has to be able to find the type and the `<=>` operator there.
- **Local Postgres and CI need another image.** `postgres:17` doesn't include pgvector; `pgvector/pgvector:pg17` does. It's the same major version, so the local data should carry over, but check that before relying on it.
- **The migration goes to a branch first** ([0038](./0038-push-commits-with-a-migration-to-a-branch-first.md)), and the table has to be live before the code that reads it.

## Consequences

- **Good:** search can find a snippet by what its code does.
- **Good:** the choice is made on numbers, and the numbers stay in the repo.
- **Bad:** another company sees people's code, with an account, a key, and terms to keep an eye on.
- **Bad:** a second AI provider to keep working, for libraries of at most 50 snippets.
- **Bad:** if the cheap fix wins, most of this record describes something we didn't build. That's still less work than building it to find out.
- **Not known yet:** how long today's search takes, whether a cutoff can tell a match from a near miss, and whether the opt-out covers a key made in Atlas.
