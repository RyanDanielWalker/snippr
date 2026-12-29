import { randomBytes } from "node:crypto";
import { hashToken } from "@/lib/api-tokens";
import type { ApiUser } from "@/lib/auth";
import {
  checkClient,
  isLoopback,
  type ClientDeps,
  type ClientRefusal,
  type TrustedClient,
} from "@/lib/oauth-clients";
import {
  AUTHORIZE_PATH,
  OAUTH_READ_SCOPE,
  OAUTH_SCOPE,
  scopeMaySave,
  type OAuthScope,
  type OAuthServer,
} from "@/lib/oauth-server";
import type { OAuthStore } from "@/lib/oauth-store";

/**
 * The rules behind the consent page, `/oauth/authorize` (see docs/adr/0093
 * and docs/adr/0095). An app sends you there with a request in the address.
 * If you press Allow, you go back to the app with a code it can trade for
 * tokens.
 *
 * The page runs `checkRequest` before it shows anything, and `answerRequest`
 * runs it again when a button is pressed. The form carries the request back
 * as text, and anyone signed in can send a form with any text in it.
 */

/** Long enough for the app to trade it, which it does straight away. */
export const CODE_LIFETIME_MS = 60 * 1000;

/**
 * Connected apps per user (docs/adr/0095). Twice the token limit, because
 * connecting the same app again leaves the old one on the list.
 */
export const CONNECTION_CAP = 20;

/** A request that passed every check. */
export type AuthorizeRequest = {
  client: TrustedClient;
  redirectUri: string;
  codeChallenge: string;
  /** What the app asked for, which is the most it can be given. */
  scope: OAuthScope;
  /** The app's own value, sent back to it untouched. */
  state: string | null;
};

export type RequestCheck =
  | { kind: "ok"; request: AuthorizeRequest }
  /** The app is who it says, but asked wrongly. It gets told, at `url`. */
  | { kind: "send-back"; url: string }
  /** Shown as an error page. Never a redirect: the address isn't trusted. */
  | { kind: "refused"; reason: ClientRefusal; clientId: string };

export type CheckDeps = ClientDeps & { server: OAuthServer };

/** OAuth's names for what can be wrong with a request. */
type RequestError =
  | "access_denied"
  | "invalid_request"
  | "invalid_scope"
  | "invalid_target"
  | "unsupported_response_type";

// Every parameter Snippr reads. OAuth allows each one only once.
const PARAMS = [
  "client_id",
  "redirect_uri",
  "response_type",
  "code_challenge",
  "code_challenge_method",
  "resource",
  "scope",
  "state",
] as const;

/**
 * Snippr's own note in the consent page's address, beside the app's request:
 * saving was unticked when an Allow couldn't go ahead. Without it the page
 * would start over with the box ticked. Named after Snippr so that it can't
 * clash with a parameter OAuth defines.
 */
const SAVE_PARAM = "snippr_save";
const SAVE_UNTICKED = "no";

/**
 * Splits the consent page's address into the app's request, without the note,
 * and whether the saving checkbox starts ticked. Anyone can write the address,
 * the app included, so the note can only untick the box. Ticked is how it
 * starts anyway, so no link can ask for more than a plain one does.
 */
export function readConsentParams(params: URLSearchParams): {
  request: URLSearchParams;
  saveTicked: boolean;
} {
  const request = new URLSearchParams(params);
  request.delete(SAVE_PARAM);
  return { request, saveTicked: params.get(SAVE_PARAM) !== SAVE_UNTICKED };
}

/** The consent page's address for a request, with the note if it's needed. */
function consentPath(params: URLSearchParams, answer: ConsentAnswer): string {
  const { request } = readConsentParams(params);
  if (answer.allow && !answer.save) request.set(SAVE_PARAM, SAVE_UNTICKED);
  return `${AUTHORIZE_PATH}?${request}`;
}

export async function checkRequest(
  deps: CheckDeps,
  params: URLSearchParams,
): Promise<RequestCheck> {
  // One given twice counts as missing, so no check can read the first copy
  // while something else uses the second.
  const get = (name: (typeof PARAMS)[number]) => {
    const values = params.getAll(name);
    return values.length === 1 ? values[0] : null;
  };

  // The app and its return address come first. Until both pass, there's
  // nowhere safe to send an error.
  const clientId = get("client_id") ?? "";
  const redirectUri = get("redirect_uri") ?? "";
  const checked = await checkClient(deps, clientId, redirectUri);
  if (!checked.ok) {
    return { kind: "refused", reason: checked.reason, clientId };
  }

  const state = get("state");
  const error = requestError(deps.server, params, get);
  if (error) {
    const url = sendBack(deps.server, { redirectUri, state }, { error });
    return { kind: "send-back", url };
  }
  return {
    kind: "ok",
    request: {
      client: checked.client,
      redirectUri,
      codeChallenge: get("code_challenge")!,
      scope: askedScope(get("scope"))!,
      state,
    },
  };
}

function requestError(
  server: OAuthServer,
  params: URLSearchParams,
  get: (name: (typeof PARAMS)[number]) => string | null,
): RequestError | null {
  if (PARAMS.some((name) => params.getAll(name).length > 1)) {
    return "invalid_request";
  }

  const responseType = get("response_type");
  if (!responseType) return "invalid_request";
  if (responseType !== "code") return "unsupported_response_type";

  // PKCE, with the challenge as a SHA-256 hash. A SHA-256 is always 43
  // characters in this encoding. Leaving the method out means "plain", where
  // the challenge is the secret itself, so it has to be named.
  if (get("code_challenge_method") !== "S256") return "invalid_request";
  if (!/^[\w-]{43}$/.test(get("code_challenge") ?? "")) {
    return "invalid_request";
  }

  if (get("resource") !== server.resource) return "invalid_target";

  if (!askedScope(get("scope"))) return "invalid_scope";
  return null;
}

/**
 * Which of Snippr's scopes a request asks for, or null if it names only
 * others. Asking for both is asking for the wider one, which includes the
 * other. Scopes Snippr doesn't have are ignored beside one it does, which
 * OAuth allows: the token endpoint says which scope was given. Naming none
 * means `snippets`, as it did when that was the only one.
 */
function askedScope(scope: string | null): OAuthScope | null {
  if (!scope) return OAUTH_SCOPE;
  const names = scope.split(" ");
  if (names.includes(OAUTH_SCOPE)) return OAUTH_SCOPE;
  if (names.includes(OAUTH_READ_SCOPE)) return OAUTH_READ_SCOPE;
  return null;
}

/** The app's return address with an answer added to it. */
function sendBack(
  server: OAuthServer,
  { redirectUri, state }: Pick<AuthorizeRequest, "redirectUri" | "state">,
  answer: { code: string } | { error: RequestError },
): string {
  const url = new URL(redirectUri);
  for (const [name, value] of Object.entries(answer)) {
    url.searchParams.set(name, value);
  }
  if (state !== null) url.searchParams.set("state", state);
  // Says which server answered, so an app connected to several can tell that
  // a code came from the one it asked.
  url.searchParams.set("iss", server.issuer);
  return url.href;
}

/**
 * The host the consent page names as where the answer goes, or null for a
 * program on this computer, which the page describes in words instead. The
 * MCP spec says the page MUST show the return address's host, so you can
 * tell when a link would send your code somewhere you don't expect. The port
 * is part of the host, so `https://claude.ai:8443/...` doesn't pass as
 * claude.ai. For `localhost`, a host and port say nothing to most people.
 */
export function returnHost(redirectUri: string): string | null {
  return isLoopback(redirectUri) ? null : new URL(redirectUri).host;
}

export type AnswerDeps = CheckDeps & {
  store: Pick<OAuthStore, "withConnectLock">;
  now?: () => Date;
};

/** The button that was pressed, and for Allow, whether saving was ticked. */
export type ConsentAnswer = { allow: false } | { allow: true; save: boolean };

/**
 * Acts on Allow or Deny, and says where the browser goes next: back to the
 * app, or back to the consent page if the request can't go ahead. The page
 * checks everything again and shows why, so the reasons are written once. An
 * Allow with saving unticked goes back with a note of that.
 */
export async function answerRequest(
  deps: AnswerDeps,
  user: ApiUser,
  params: URLSearchParams,
  answer: ConsentAnswer,
): Promise<string> {
  const consentPage = consentPath(params, answer);
  if (!user || user.isGuest) return consentPage;

  const checked = await checkRequest(deps, params);
  if (checked.kind === "refused") return consentPage;
  if (checked.kind === "send-back") return checked.url;

  const { request } = checked;
  if (!answer.allow) {
    return sendBack(deps.server, request, { error: "access_denied" });
  }

  // The smaller of what the app asked for and what you chose. Both have to
  // say yes to saving, because the form can be written by hand: an app that
  // asked only to read never gets more, whatever the form says
  // (docs/adr/0099, "How it fits together").
  const scope =
    scopeMaySave(request.scope) && answer.save ? OAUTH_SCOPE : OAUTH_READ_SCOPE;

  const code = randomBytes(32).toString("base64url");
  // The count and the insert share one lock, so the count is still true when
  // the insert lands (docs/adr/0025).
  const connected = await deps.store.withConnectLock(
    user.id,
    async (locked) => {
      const now = (deps.now ?? (() => new Date()))();
      if ((await locked.count(user.id, now)) >= CONNECTION_CAP) return false;
      await locked.connect(
        {
          userId: user.id,
          clientId: request.client.id,
          clientName: request.client.name,
          scope,
          code: {
            codeHash: hashToken(code),
            codeChallenge: request.codeChallenge,
            redirectUri: request.redirectUri,
            resource: deps.server.resource,
            expiresAt: new Date(now.getTime() + CODE_LIFETIME_MS),
          },
        },
        now,
      );
      return true;
    },
  );
  return connected ? sendBack(deps.server, request, { code }) : consentPage;
}
