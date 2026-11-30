/**
 * How Snippr says when a snippet or a token was made: "Nov 16, 2026". The
 * year is always there, even this year, so a date never leaves you guessing
 * which year it means (Ryan's call, 2026-11-30, in docs/ROADMAP.md).
 *
 * `timeZone` decides which day a moment falls on. A snippet saved at 9pm in
 * New York is already the next day in UTC, so the browser passes its own
 * zone. The server, which can't know it, passes "UTC" (see useTimeZone).
 */
export function formatCreated(
  iso: string,
  timeZone: string | undefined,
): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone,
  }).format(new Date(iso));
}
