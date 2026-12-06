/**
 * When an MCP request should record that its token was used (see
 * docs/adr/0092, decision 3).
 *
 * Every MCP request signs in with a token, and a client like Claude Code
 * can make several requests a second while it works. Writing the time on
 * every one would be a database write per tool call. So a request writes
 * only when the stored time is missing or more than an hour old. The
 * Connect page shows a day, not a time, so a date up to an hour behind
 * looks the same.
 *
 * For example, with a token last used at 9:00: a request at 9:40 writes
 * nothing, and one at 10:01 writes 10:01.
 */

export const LAST_USED_EVERY_MS = 60 * 60 * 1000;

export function shouldRecordUse(lastUsedAt: Date | null, now: Date): boolean {
  if (!lastUsedAt) return true;
  return now.getTime() - lastUsedAt.getTime() > LAST_USED_EVERY_MS;
}
