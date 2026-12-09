import { currentUser } from "@/lib/auth";
import { withErrors } from "@/lib/api-errors";
import { disconnectApp } from "@/lib/oauth-connections";
import { oauthStore } from "@/lib/oauth-store";

// Disconnect an app from the Connect page. The rules live in
// src/lib/oauth-connections.ts, where they're tested (docs/adr/0093). Like
// /api/tokens, only a browser session can use it: an app can't disconnect
// itself or another app. The page reads the list from the store directly,
// so there's no GET.

export const DELETE = withErrors(async (req: Request) =>
  disconnectApp(oauthStore, await currentUser(), req),
);
