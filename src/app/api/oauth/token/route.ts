import { oauthStore } from "@/lib/oauth-store";
import { handleTokenRequest } from "@/lib/oauth-tokens";

// Where a connected app trades its code or refresh token for new tokens; the
// rules live in src/lib/oauth-tokens.ts (docs/adr/0093, docs/adr/0096). No
// session and no Bearer token: the code or refresh token in the body is what
// signs the request in.

export const POST = (req: Request) =>
  handleTokenRequest({ store: oauthStore }, req);
