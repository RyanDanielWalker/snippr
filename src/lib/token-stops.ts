/**
 * When a personal token stops working by itself (see docs/adr/0104).
 *
 * A token stops 90 days after its last use, or 90 days after it was made if
 * it's never been used. Each use starts the 90 days again, so an app in use
 * stays connected and a forgotten token stops being a way in. For example,
 * one last used on 1 March stops on 30 May.
 *
 * It's worked out from dates the token already has, each time it's asked, so
 * there's no expiry to store and no job to run. An app connected through
 * OAuth has its own rule, 30 days (src/lib/oauth-tokens.ts).
 */

/** The two dates the rule goes by. */
type TokenDates = { createdAt: Date; lastUsedAt: Date | null };

export const UNUSED_DAYS = 90;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The moment a token stops unless it's used before then. At that moment it
 * has already stopped, like an OAuth token at its `expiresAt`.
 *
 * `lastUsedAt` is saved at most once an hour (src/lib/token-last-used.ts), so
 * this can be up to an hour early. Out of 90 days, that's not worth a write
 * on every request.
 */
export function tokenStopsAt({ createdAt, lastUsedAt }: TokenDates): Date {
  return new Date((lastUsedAt ?? createdAt).getTime() + UNUSED_DAYS * DAY_MS);
}

/**
 * Whether a token has stopped. Sign-in and the Connect page both ask this,
 * so the page can't say a token works when sign-in would refuse it.
 */
export function tokenHasStopped(token: TokenDates, now: Date): boolean {
  return tokenStopsAt(token) <= now;
}
