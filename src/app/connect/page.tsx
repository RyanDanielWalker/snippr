import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { scopeMaySave } from "@/lib/oauth-server";
import { oauthStore } from "@/lib/oauth-store";
import { tokenHasStopped, tokenStopsAt } from "@/lib/token-stops";
import { tokenStore } from "@/lib/token-store";
import ConnectClient from "@/components/ConnectClient";
import { ToastProvider } from "@/components/Toaster";

export const metadata: Metadata = { title: "Connect an MCP client" };

export default async function ConnectPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login");

  const now = new Date();
  // Guests can't make tokens (docs/adr/0024) or connect apps (the consent
  // page refuses them), so they have none of either to list.
  const [tokens, connections] = session.user.isGuest
    ? [[], []]
    : await Promise.all([
        tokenStore.list(session.user.id),
        oauthStore.list(session.user.id, now),
      ]);

  return (
    <ToastProvider>
      <ConnectClient
        isGuest={session.user.isGuest}
        tokens={tokens.map((t) => ({
          ...toRow(t.id, t.name, t),
          // Whether it has stopped is settled here, not in the browser, so
          // the two renders of the page can't disagree (docs/adr/0104).
          stops: {
            at: tokenStopsAt(t).toISOString(),
            stopped: tokenHasStopped(t, now),
          },
        }))}
        connections={connections.map((c) => toRow(c.id, c.clientName, c))}
      />
    </ToastProvider>
  );
}

// The browser formats every date in the reader's time zone (CreatedDate). It
// gets a yes or no, not the scope, so what each scope means stays in
// scopeMaySave (docs/adr/0099, docs/adr/0102).
function toRow(
  id: string,
  name: string,
  {
    createdAt,
    lastUsedAt,
    scope,
  }: { createdAt: Date; lastUsedAt: Date | null; scope: string },
) {
  return {
    id,
    name,
    createdAt: createdAt.toISOString(),
    lastUsedAt: lastUsedAt?.toISOString() ?? null,
    canSave: scopeMaySave(scope),
  };
}
