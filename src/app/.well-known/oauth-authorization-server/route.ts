import { withErrors } from "@/lib/api-errors";
import { authorizationServerMetadata } from "@/lib/oauth-metadata";
import { oauthServer } from "@/lib/oauth-server";

// Lists the consent page, the token endpoint, and what they support (RFC
// 8414). The second step of discovery; see src/lib/oauth-metadata.ts and
// docs/adr/0093. Public by design: the same for everyone, so no user is
// looked up.

export const GET = withErrors(async () =>
  Response.json(authorizationServerMetadata(oauthServer(process.env))),
);
