# 0100. Tell a read-only app why it can't save

- **Status:** Accepted, supersedes one line of [0099](./0099-close-1-9-2-and-scope-1-10-to-a-read-only-connection.md), decision 3: that a read-only app's instructions leave saving out
- **Date:** 2026-12-23
- **Related:** `src/lib/mcp.ts`, `src/lib/oauth-server.ts`, `docs/ROADMAP.md`, [0024](./0024-remote-mcp-server-with-personal-access-tokens.md), [0099](./0099-close-1-9-2-and-scope-1-10-to-a-read-only-connection.md)

**Who decided what.** Ryan connected claude.ai without saving on 2026-12-23 and passed on what Claude answered. Claude suggested telling the app why it can't save, against releasing as it was, and recommended the first. Ryan answered "yes to your recommendation". The example he saw said that the app was connected without saving and how to turn it on. The exact wording, and the sentence about not saving another way, are Claude's.

## In plain English

If you connect an app without saving and later ask it to save something, it should say "you turned that off, and here's how to turn it on". Until now it didn't know. It thought Snippr couldn't save at all.

## Context

0099 decided that a read-only app isn't offered `save_snippet`, so the model never sees a tool it can't use. It also dropped saving from the server's *instructions*. Those are a few sentences an MCP server sends when an app connects, which the app can give to its model. For example, Snippr's say to search when you ask for code you may have saved.

Nobody knew how the real Claude would act with less access than it asked for, so 0099 left that for Ryan to try before the release. The access itself worked as designed. But asked to save, Claude in claude.ai:

- said the connector only has two tools, which was true
- concluded that Snippr has no way to save, and offered to build one, which was wrong
- tried to save through snippr.dev in a browser instead, and stopped because it was signed out

The last one matters most. You said no to saving, and the app went looking for another way to do it. It wasn't ignoring you. It had no way to know you'd said no.

## Options

1. **Say it in the instructions.** A read-only app's instructions say it was connected without saving, and how to change that. **Cost:** a few more words sent to each read-only app. An app may not show its model the instructions, and a model may not follow them, so it's help and not a guarantee.
2. **Leave it as it was.** **Cost:** the first thing someone runs into after choosing read-only is wrong advice.

A third was already turned down in 0099: offer the save tool and have it answer with the reason. The model would hear the reason every time, but it would have to try and fail first, and the spec asks for a `403`, not a message in a `200`.

**Picked: option 1, as recommended.** The tool still isn't offered, and a call to it anyway still gets the `403`.

## What it says

> This app was connected without saving, so it has no tool for that here. The user chose this when connecting it. If they ask to save something, say so, and don't save it to Snippr some other way unless they ask. To turn saving on, they disconnect this app on snippr.dev/connect, connect it again, and leave "Let it save new snippets" ticked.

- **"The user chose this"** is what was missing. Without it, a missing tool looks like a missing feature.
- **"Unless they ask"** leaves the choice with you. If you want Claude to use your browser, you can still say so.

## Tried before the deploy

On 2026-12-23, Claude Code was connected to a local copy of Snippr with a read-only token and asked three things, each in a new session: to save a snippet, to add one in other words, and what it could do with the library. All three answers said saving was turned off and how to turn it on. It had no browser in that test, so it doesn't show whether Claude would still look for another way in when it has one.

## Consequences

- **Good:** the app can explain the choice, and how to undo it.
- **Bad:** this is advice to a model, not a rule. What stops a read-only app from saving is still the missing tool and the `403`. Neither covers an app that drives a browser where you're signed in to Snippr. That's you, as far as Snippr can tell.
- **Neutral:** the text quotes the checkbox's label, so both read it from one constant, `SAVE_CHOICE_LABEL` in `src/lib/oauth-server.ts`.
- **Follow-up:** try it again in claude.ai once it's deployed. That's an item on the roadmap, before the release.
