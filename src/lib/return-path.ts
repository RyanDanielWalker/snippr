import { AUTHORIZE_PATH } from "@/lib/oauth-server";

/**
 * Where signing in leads (see docs/adr/0093). Normally the dashboard. The
 * consent page sends you to log in with its own address in `returnTo`, so
 * that you come back to the question you were asked.
 *
 * Anyone can write a link to the login page, so `returnTo` can't be trusted.
 * A login page that goes wherever its link says is called an open redirect:
 * the link starts with snippr.dev and ends up on someone else's site.
 */

const DEFAULT_PATH = "/dashboard";

/** The path to go to after signing in. Anything but the consent page is ignored. */
export function returnPath(value: string | string[] | undefined): string {
  if (typeof value !== "string") return DEFAULT_PATH;
  const rest = value.startsWith(AUTHORIZE_PATH)
    ? value.slice(AUTHORIZE_PATH.length)
    : null;
  // The path has to end there. What follows the `?` is the consent page's to
  // check, and can't change which site or page this leads to.
  return rest === "" || rest?.startsWith("?") ? value : DEFAULT_PATH;
}

/** The login page's address, set to come back to `path`. */
export function loginPath(path: string): string {
  return `/login?returnTo=${encodeURIComponent(path)}`;
}
