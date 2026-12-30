import { createHash, randomBytes } from "node:crypto";
import { apiError, unauthorized } from "@/lib/api-errors";
import type { ApiUser } from "@/lib/auth";
import { isGuest } from "@/lib/guest";
import {
  ACCESS_TOKEN_PREFIX,
  OAUTH_READ_SCOPE,
  OAUTH_SCOPE,
  scopeMaySave,
  type OAuthScope,
} from "@/lib/oauth-server";
import type { OAuthStore } from "@/lib/oauth-store";
import { parseBody } from "@/lib/request-body";
import { createTokenSchema, deleteByIdSchema } from "@/lib/schemas";
import { tokenHasStopped } from "@/lib/token-stops";

/**
 * Personal access tokens, and how an MCP client signs in with one (see
 * docs/adr/0024) or with an OAuth access token (docs/adr/0093), which
 * src/lib/oauth-tokens.ts hands out. Like src/lib/snippets.ts, the handlers
 * take the user, the request, and a store, so the rules are tested without a
 * database (docs/adr/0018).
 *
 * A token is `snippr_` and 32 random bytes. Only its SHA-256 is stored, so
 * the database never holds a token that works. A plain hash is enough
 * here, unlike a password: the token is random and long, so there's
 * nothing to guess, and a fast hash keeps every MCP request to one lookup.
 */

export const TOKEN_PREFIX = "snippr_";

// Room for a token per client and machine, without letting a leaked
// session mint thousands.
export const TOKEN_CAP = 10;

export type TokenSummary = {
  id: string;
  name: string;
  createdAt: Date;
  /** When an MCP request last signed in with it, or null if none has. */
  lastUsedAt: Date | null;
  /** What it may do. Read it with `scopeMaySave` (docs/adr/0102). */
  scope: string;
};

/**
 * What the MCP sign-in looks up by a token's hash: whose token it is, which
 * token, so the request can record its use (docs/adr/0092), its two dates,
 * which say whether it has stopped (docs/adr/0104), and what it may do
 * (docs/adr/0102).
 */
export type TokenOwner = {
  id: string;
  guestExpiresAt: Date | null;
  token: {
    id: string;
    createdAt: Date;
    lastUsedAt: Date | null;
    scope: string;
  };
};

/** What making a token reads and writes, both under one lock. */
export type TokenCreateStore = Pick<TokenStore, "count" | "create">;

export type TokenStore = {
  /** The user's tokens, oldest first. Never the hash. What the Connect page reads. */
  list(userId: string): Promise<TokenSummary[]>;
  count(userId: string): Promise<number>;
  create(data: {
    userId: string;
    name: string;
    tokenHash: string;
    /**
     * Required, though the column has a default: that default may save, so
     * leaving this out by mistake would give more access, not less.
     */
    scope: OAuthScope;
  }): Promise<TokenSummary>;
  /** Only deletes a token the user owns. False means nothing matched. */
  delete(id: string, userId: string): Promise<boolean>;
  /** Who a token belongs to, by its hash, or null if no token has it. */
  findUser(tokenHash: string): Promise<TokenOwner | null>;
  /**
   * Sets a token's last use. Only touches a token the user owns, and does
   * nothing if the token has been revoked since.
   */
  recordUse(id: string, userId: string, at: Date): Promise<void>;
  /**
   * Runs `work` with the user's other token creates held until it
   * finishes, like SnippetStore's (docs/adr/0025).
   */
  withCreateLock<T>(
    userId: string,
    work: (store: TokenCreateStore) => Promise<T>,
  ): Promise<T>;
};

export function generateToken(): string {
  return TOKEN_PREFIX + randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** The token from an `Authorization: Bearer ...` header, or null. */
export function bearerToken(req: Request): string | null {
  const match = req.headers
    .get("authorization")
    ?.match(/^Bearer[ \t]+(\S+)[ \t]*$/i);
  return match ? match[1] : null;
}

/**
 * A request signed in by a token: who it is, and what to record the use on.
 * For a personal token that's the token itself. An OAuth access token is
 * gone within the hour, so there it's the connection it belongs to.
 */
export type TokenSignIn = {
  user: NonNullable<ApiUser>;
  kind: "personal" | "oauth";
  used: { id: string; lastUsedAt: Date | null };
  /**
   * Whether this request may save new snippets. It depends on the scope
   * stored on the personal token (docs/adr/0102) or on the app's connection
   * (docs/adr/0099).
   */
  maySave: boolean;
};

/**
 * Why a token didn't sign in. `unused` is a real personal token that went too
 * long without a use (docs/adr/0104), which gets a message of its own.
 * Everything else is `invalid`: none sent, unknown, revoked, a guest's, or an
 * app's that ran out.
 */
export type SignInRefusal = "invalid" | "unused";

export type SignInResult =
  { ok: true; signIn: TokenSignIn } | { ok: false; reason: SignInRefusal };

const INVALID: SignInResult = { ok: false, reason: "invalid" };

export type SignInDeps = {
  findTokenUser: TokenStore["findUser"];
  findOAuthToken: OAuthStore["findToken"];
  /**
   * The address an OAuth token must have been issued for: this server's. A
   * function, so a personal token never depends on it being configured.
   */
  oauthResource: () => string;
};

/**
 * Who a request's token signs in as, or why it doesn't. The token side of
 * `currentUser()` in src/lib/auth.ts. The prefix says which kind it is, so
 * each request makes one lookup, and a refresh token makes none.
 */
export async function signInWithToken(
  deps: SignInDeps,
  req: Request,
  now: Date,
): Promise<SignInResult> {
  const token = bearerToken(req);
  if (token?.startsWith(TOKEN_PREFIX)) return signInPersonal(deps, token, now);
  if (token?.startsWith(ACCESS_TOKEN_PREFIX)) {
    return signInOAuth(deps, token, now);
  }
  return INVALID;
}

async function signInPersonal(
  deps: SignInDeps,
  token: string,
  now: Date,
): Promise<SignInResult> {
  const owner = await deps.findTokenUser(hashToken(token));
  // Guests can't make tokens. Refusing one anyway means a guest's token,
  // however it came to exist, never outlives the guest's 24 hours.
  if (!owner || isGuest(owner)) return INVALID;
  if (tokenHasStopped(owner.token, now)) {
    return { ok: false, reason: "unused" };
  }
  const { id, lastUsedAt, scope } = owner.token;
  return {
    ok: true,
    signIn: {
      user: { id: owner.id, isGuest: false },
      kind: "personal",
      used: { id, lastUsedAt },
      maySave: scopeMaySave(scope),
    },
  };
}

/**
 * An access token an app got from the token endpoint (docs/adr/0093).
 * Disconnecting the app deletes its tokens, so one that's found belongs to a
 * connection that still stands.
 */
async function signInOAuth(
  deps: SignInDeps,
  token: string,
  now: Date,
): Promise<SignInResult> {
  const found = await deps.findOAuthToken(hashToken(token));
  if (
    !found ||
    found.kind !== "ACCESS" ||
    found.expiresAt <= now ||
    found.resource !== deps.oauthResource() ||
    // The consent page refuses guests. Refused here too, as above.
    isGuest(found.connection.user)
  ) {
    return INVALID;
  }
  const { id, userId, lastUsedAt, scope } = found.connection;
  return {
    ok: true,
    signIn: {
      user: { id: userId, isGuest: false },
      kind: "oauth",
      used: { id, lastUsedAt },
      // Read from the connection, not the token, so a refreshed token can
      // never hold more than the Allow that made it.
      maySave: scopeMaySave(scope),
    },
  };
}

function tokenNotFound() {
  return apiError(403, "Token not found.");
}

/** Makes a token and answers with it. The only time it's ever sent. */
export async function createToken(
  store: TokenStore,
  user: ApiUser,
  req: Request,
): Promise<Response> {
  if (!user) return unauthorized();
  // A guest's library is gone in 24 hours (docs/adr/0012); a credential
  // shouldn't be the thing that lasts.
  if (user.isGuest) {
    return apiError(403, "Demo guests can't make tokens. Sign in first.");
  }

  const body = await parseBody(req, createTokenSchema);
  if (!body.ok) return body.response;

  // The count and the insert share one lock, so the count is still true
  // when the insert lands (docs/adr/0025).
  return store.withCreateLock(user.id, async (locked) => {
    if ((await locked.count(user.id)) >= TOKEN_CAP) {
      return apiError(
        409,
        `You've hit the ${TOKEN_CAP} token limit. Revoke one to make room.`,
      );
    }

    const token = generateToken();
    const summary = await locked.create({
      userId: user.id,
      name: body.data.name,
      tokenHash: hashToken(token),
      scope: body.data.save ? OAUTH_SCOPE : OAUTH_READ_SCOPE,
    });
    return Response.json({ ...summary, token });
  });
}

export async function deleteToken(
  store: TokenStore,
  user: ApiUser,
  req: Request,
): Promise<Response> {
  if (!user) return unauthorized();

  const body = await parseBody(req, deleteByIdSchema);
  if (!body.ok) return body.response;

  // Matches on id and userId, so missing and someone else's look the same.
  if (!(await store.delete(body.data.id, user.id))) return tokenNotFound();
  return Response.json({ success: true });
}
