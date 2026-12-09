import { apiError, unauthorized } from "@/lib/api-errors";
import type { ApiUser } from "@/lib/auth";
import type { OAuthStore } from "@/lib/oauth-store";
import { parseBody } from "@/lib/request-body";
import { deleteByIdSchema } from "@/lib/schemas";

/**
 * Disconnecting an app from the Connect page (docs/adr/0093). The route is
 * `DELETE /api/connections`, and it works like revoking a personal token in
 * src/lib/api-tokens.ts: the store and the user come in, so the rules are
 * tested without a database (docs/adr/0018).
 *
 * Deleting the connection deletes its code and tokens with it, so the app's
 * next MCP request is refused, and so is its next refresh. It has to ask
 * again, and someone has to press Allow.
 */
export async function disconnectApp(
  store: Pick<OAuthStore, "disconnect">,
  user: ApiUser,
  req: Request,
): Promise<Response> {
  if (!user) return unauthorized();

  const body = await parseBody(req, deleteByIdSchema);
  if (!body.ok) return body.response;

  // Matches on id and userId, so missing and someone else's look the same.
  // A guest can't have a connection (the consent page refuses guests), so a
  // guest always gets this too.
  if (!(await store.disconnect(body.data.id, user.id))) {
    return apiError(403, "Connection not found.");
  }
  return Response.json({ success: true });
}
