/**
 * A snippet's tags with repeats dropped, each kept where it first appears.
 * `["react", "hooks", "react"]` becomes `["react", "hooks"]`.
 *
 * Two places need it. The request schema runs it, so typing `react, react`
 * in the form, or sending it from an MCP client, saves one `react`. And the
 * card and the preview run it before drawing, because each tag is its own
 * React key, and a snippet saved before the schema did this can still hold a
 * repeat. Two items with the same key get a console warning, and React can
 * draw the list wrongly after an edit (2026-12-01 audit, finding 5).
 *
 * A repeat means the same text exactly. `React` and `react` are two tags,
 * the same way they're two keys.
 */
export function uniqueTags(tags: readonly string[]): string[] {
  return [...new Set(tags)];
}
