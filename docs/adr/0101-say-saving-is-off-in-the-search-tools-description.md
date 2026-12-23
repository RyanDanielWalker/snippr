# 0101. Say saving is off in the search tool's description

- **Status:** Accepted, supersedes where [0100](./0100-tell-a-read-only-app-why-it-cant-save.md) puts the explanation, and its wording
- **Date:** 2026-12-23
- **Related:** `src/lib/mcp.ts`, `docs/ROADMAP.md`, [0099](./0099-close-1-9-2-and-scope-1-10-to-a-read-only-connection.md), [0100](./0100-tell-a-read-only-app-why-it-cant-save.md)

**Who decided what.** Claude laid out the three options below and recommended the first. Ryan picked it on 2026-12-23: "yes, add it to the search tool's description". Keeping the explanation in the instructions as well, and the exact wording, are Claude's choices.

## In plain English

0100 told read-only apps that saving is off, in a place claude.ai doesn't seem to look. This puts it where every app has to look: in the description of a tool.

## Context

0100 put the explanation in the MCP server's *instructions*, a few sentences a server sends when an app connects. It was tried with Claude Code before the deploy, and all three answers got it right.

Then Ryan tried claude.ai with 0100 live. Claude said the connector "can only search and read", didn't mention that saving had been turned off, and opened snippr.dev in a browser to save it there. That was the same as before 0100.

The likely reason is that claude.ai doesn't pass instructions on to its model. Read on 2026-12-23:

- **The MCP spec makes it optional.** Instructions "can be used by clients to improve an LLM's understanding of available tools".
- **Bug reports say claude.ai's connectors drop them**, [for example this one](https://claudeissues.com/issue/41834-mcp-server-instructions-from-initialize-response-not-injected-into-context-for-h). They come from users, and nothing official was found that confirms or denies it.
- **Anthropic's docs say what is read:** a tool's name and description, "because those are what Claude reads when it decides to call a tool" ([Test your connector](https://claude.com/docs/connectors/building/testing)).

The test before the deploy couldn't have caught this. It used Claude Code, which does pass instructions on.

## Options

1. **Add it to `search_snippets`' description, for read-only apps only.** **Cost:** a search tool's description also talks about saving.
2. **Add a tool, "Why saving is off", whose answer explains it.** **Cost:** one more tool in every read-only app's list, and one more step before Claude can answer.
3. **Release as it was.** **Cost:** claude.ai keeps giving the wrong advice, and it's probably where most people connect.

Each was tried three times in new Claude Code sessions, against a fake Snippr that sent no instructions, with a pretend browser on offer:

| Version | Said saving was turned off |
| --- | --- |
| Neither (what claude.ai seems to see) | 0 of 3 |
| Option 1 | 3 of 3 |
| Option 2 | 3 of 3 |

No version opened the pretend browser. So this shows the explanation gets through, and doesn't show whether it stops claude.ai from trying a browser.

**Picked: option 1, as recommended.** It worked as well as option 2, with nothing extra to list or call.

## What it says

> This app can't save: the user turned saving off when they connected it. To turn it on, they disconnect this app on snippr.dev/connect, connect it again, and leave "Let it save new snippets" ticked.

It goes at the end of `search_snippets`' description, and only for a connection that can't save. The instructions say the same, plus one sentence the description leaves out: if you ask to save something, say so, and don't save it to Snippr some other way unless you ask. A description should say facts about a tool. How to behave belongs in the instructions, for the apps that read them.

## Consequences

- **Good:** the explanation no longer depends on whether an app shows its model the instructions.
- **Bad:** Claude Code gets the same two sentences twice.
- **Bad:** it's still help and not a rule, as 0100 says. What stops a save is the missing tool and the `403`.
- **Lesson:** claude.ai and Claude Code are different clients. Something that works in one has to be tried in the other.
- **Follow-up:** one more try in claude.ai once this is deployed, on the roadmap before the release.
