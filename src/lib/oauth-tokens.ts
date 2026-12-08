import { createHash, randomBytes } from "node:crypto";
import { hashToken } from "@/lib/api-tokens";
import type {
  OAuthStore,
  StoredCode,
  StoredToken,
  Trade,
} from "@/lib/oauth-store";

/**
 * The rules behind the token endpoint, `POST /api/oauth/token` (see
 * docs/adr/0093, decision 3, and docs/adr/0096). An app trades the code from
 * the consent page for an access token and a refresh token, and later trades
 * the refresh token for a new pair.
 *
 * There's no signed-in user here. The app calls this itself, not through your
 * browser, so there's no session. What it proves is that it holds the code
 * and the secret behind it, or the refresh token. The user comes from the
 * row that matches.
 */

// Personal tokens start with `snippr_`, and anything can follow. The hyphen
// is what keeps the three kinds apart, so a leaked token says what it is.
export const ACCESS_TOKEN_PREFIX = "snippr-access_";
export const REFRESH_TOKEN_PREFIX = "snippr-refresh_";

export const ACCESS_TOKEN_LIFETIME_MS = 60 * 60 * 1000;
export const REFRESH_TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

/** Logged when a second use disconnects an app. Search the logs for this. */
export const REUSE_LOG = "Disconnected an OAuth app:";

export type TokenDeps = {
  store: Pick<
    OAuthStore,
    "findCode" | "findToken" | "tradeCode" | "rotateRefreshToken" | "disconnect"
  >;
  now?: () => Date;
  /** Where a second use and anything that throws go. */
  log?: (...args: unknown[]) => void;
};

/** OAuth's names for what can go wrong. Apps read these, not the status. */
type TokenError =
  | "invalid_grant"
  | "invalid_request"
  | "invalid_target"
  | "server_error"
  | "unsupported_grant_type";

// Every parameter Snippr reads. OAuth says to ignore any others.
const PARAMS = [
  "grant_type",
  "client_id",
  "code",
  "code_verifier",
  "redirect_uri",
  "refresh_token",
  "resource",
] as const;

type Params = Partial<Record<(typeof PARAMS)[number], string>>;

// Keeps tokens out of every cache between here and the app.
const headers = { "Cache-Control": "no-store" };

/**
 * OAuth's own error shape, not the one in src/lib/api-errors.ts: `error` is a
 * code for the app, and the description is for whoever is debugging it.
 */
function tokenError(
  error: TokenError,
  description: string,
  status = 400,
): Response {
  return Response.json(
    { error, error_description: description },
    { status, headers },
  );
}

// One answer for made up, expired, used, and someone else's, so it says
// nothing about which codes and tokens exist.
function invalidGrant(): Response {
  return tokenError(
    "invalid_grant",
    "The code or refresh token is wrong, expired, or already used.",
  );
}

function missing(name: keyof Params): Response {
  return tokenError("invalid_request", `${name} is missing.`);
}

export async function handleTokenRequest(
  deps: TokenDeps,
  req: Request,
): Promise<Response> {
  try {
    return await answer(deps, req);
  } catch (err) {
    // Not withErrors: its message would land where an app expects a code.
    (deps.log ?? console.error)("Token endpoint threw:", err);
    return tokenError("server_error", "Something broke. Try again.", 500);
  }
}

async function answer(deps: TokenDeps, req: Request): Promise<Response> {
  const type = req.headers.get("content-type")?.split(";")[0].trim();
  if (type?.toLowerCase() !== "application/x-www-form-urlencoded") {
    return tokenError(
      "invalid_request",
      "Send the body as application/x-www-form-urlencoded.",
    );
  }

  const form = new URLSearchParams(await req.text());
  const params: Params = {};
  for (const name of PARAMS) {
    const values = form.getAll(name);
    if (values.length > 1) {
      return tokenError("invalid_request", `${name} was sent twice.`);
    }
    // OAuth counts an empty value as not sent.
    if (values[0]) params[name] = values[0];
  }

  switch (params.grant_type) {
    case undefined:
      return missing("grant_type");
    case "authorization_code":
      return tradeCode(deps, params);
    case "refresh_token":
      return refresh(deps, params);
    default:
      return tokenError(
        "unsupported_grant_type",
        "Use authorization_code or refresh_token.",
      );
  }
}

async function tradeCode(deps: TokenDeps, params: Params): Promise<Response> {
  if (!params.code) return missing("code");
  if (!params.code_verifier) return missing("code_verifier");
  if (!params.client_id) return missing("client_id");

  const code = await deps.store.findCode(hashToken(params.code));
  if (
    !code ||
    code.connection.clientId !== params.client_id ||
    !sameIfSent(params.redirect_uri, code.redirectUri) ||
    !verifierMatches(params.code_verifier, code.codeChallenge)
  ) {
    return invalidGrant();
  }
  return tradeIn(deps, params, code, deps.store.tradeCode);
}

async function refresh(deps: TokenDeps, params: Params): Promise<Response> {
  if (!params.refresh_token) return missing("refresh_token");

  const token = await deps.store.findToken(hashToken(params.refresh_token));
  if (
    !token ||
    token.kind !== "REFRESH" ||
    !sameIfSent(params.client_id, token.connection.clientId)
  ) {
    return invalidGrant();
  }
  return tradeIn(deps, params, token, deps.store.rotateRefreshToken);
}

/** For what an app may leave out, but can't get wrong (docs/adr/0096). */
function sameIfSent(sent: string | undefined, stored: string): boolean {
  return sent === undefined || sent === stored;
}

/**
 * PKCE: whether `verifier` is the secret whose SHA-256 the app sent to the
 * consent page. Only the app that started the request knows it.
 */
export function verifierMatches(verifier: string, challenge: string): boolean {
  return (
    createHash("sha256").update(verifier).digest("base64url") === challenge
  );
}

/**
 * Uses up a code or refresh token and answers with a new pair. If it was used
 * before, someone may have a copy, so the app is disconnected instead.
 *
 * Call it only once the rest of the request has passed. Otherwise someone who
 * found an old code, without its secret, could disconnect the app with it.
 */
async function tradeIn(
  { store, now: clock = () => new Date(), log = console.warn }: TokenDeps,
  params: Params,
  old: StoredCode | StoredToken,
  spend: (trade: Trade) => Promise<boolean>,
): Promise<Response> {
  if (!sameIfSent(params.resource, old.resource)) {
    return tokenError(
      "invalid_target",
      "resource is not the one that was allowed.",
    );
  }

  const { connection } = old;
  if (!old.usedAt) {
    const now = clock();
    if (old.expiresAt <= now) return invalidGrant();

    const access = newToken(ACCESS_TOKEN_PREFIX);
    const refresh = newToken(REFRESH_TOKEN_PREFIX);
    const spent = await spend({
      id: old.id,
      connectionId: connection.id,
      userId: connection.userId,
      now,
      access: {
        tokenHash: hashToken(access),
        expiresAt: new Date(now.getTime() + ACCESS_TOKEN_LIFETIME_MS),
      },
      refresh: {
        tokenHash: hashToken(refresh),
        expiresAt: new Date(now.getTime() + REFRESH_TOKEN_LIFETIME_MS),
      },
    });
    if (spent) {
      return Response.json(
        {
          access_token: access,
          token_type: "Bearer",
          expires_in: ACCESS_TOKEN_LIFETIME_MS / 1000,
          refresh_token: refresh,
          scope: connection.scope,
        },
        { headers },
      );
    }
  }

  // Used before this request, or by another one while this one was running.
  // False means the app was already disconnected, so there's nothing to log.
  if (await store.disconnect(connection.id, connection.userId)) {
    log(REUSE_LOG, {
      reason: "a code or refresh token was used twice",
      clientId: connection.clientId,
      connectionId: connection.id,
    });
  }
  return invalidGrant();
}

function newToken(prefix: string): string {
  return prefix + randomBytes(32).toString("base64url");
}
