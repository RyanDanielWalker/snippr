import { after } from "next/server";
import { withErrors } from "@/lib/api-errors";
import { snippetStore } from "@/lib/library-store";
import { oauthServer } from "@/lib/oauth-server";
import { oauthStore } from "@/lib/oauth-store";
import { tokenStore } from "@/lib/token-store";
import { aiLimitStore } from "@/lib/ai-usage";
import { askClaude } from "@/lib/ai";
import { handleMcpRequest } from "@/lib/mcp";

// The MCP server; the rules live in src/lib/mcp.ts (docs/adr/0024). Signed
// in by a personal token or an OAuth access token, not by session. Only POST:
// without sessions there's no stream to GET and nothing to DELETE, and Next
// answers both with a 405.

export const POST = withErrors(async (req: Request) =>
  handleMcpRequest(
    {
      snippets: snippetStore,
      // AI search reads only snippets that aren't archived or deleted
      // (docs/adr/0056, docs/adr/0067).
      search: {
        ...aiLimitStore(req),
        countSnippets: snippetStore.countActive,
        listSnippets: snippetStore.listActive,
        ask: askClaude,
      },
      findTokenUser: tokenStore.findUser,
      findOAuthToken: oauthStore.findToken,
      oauthResource: () => oauthServer(process.env).resource,
      oauthServer: () => oauthServer(process.env),
      // The last-used write runs once the response is sent (docs/adr/0092).
      recordTokenUse: tokenStore.recordUse,
      recordConnectionUse: oauthStore.recordUse,
      afterResponse: after,
    },
    req,
  ),
);
