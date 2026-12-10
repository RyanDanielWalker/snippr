import { withErrors } from "@/lib/api-errors";
import { resourceMetadata } from "@/lib/oauth-metadata";
import { oauthServer } from "@/lib/oauth-server";

// Tells an app which server hands out tokens for /api/mcp (RFC 9728). The
// first step of discovery; see src/lib/oauth-metadata.ts and docs/adr/0093.
// Public by design: the same for everyone, so no user is looked up.

export const GET = withErrors(async () =>
  Response.json(resourceMetadata(oauthServer(process.env))),
);
