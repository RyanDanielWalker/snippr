import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { scopeMaySave } from "@/lib/oauth-server";
import { oauthStore } from "@/lib/oauth-store";
import { tokenStore } from "@/lib/token-store";
import ConnectClient from "@/components/ConnectClient";
import { ToastProvider } from "@/components/Toaster";

export const metadata: Metadata = { title: "Connect an MCP client" };

export default async function ConnectPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login");

  // Guests can't make tokens (docs/adr/0024) or connect apps (the consent
  // page refuses them), so they have none of either to list.
  const [tokens, connections] = session.user.isGuest
    ? [[], []]
    : await Promise.all([
        tokenStore.list(session.user.id),
        oauthStore.list(session.user.id, new Date()),
      ]);

  return (
    <ToastProvider>
      <ConnectClient
        isGuest={session.user.isGuest}
        tokens={tokens.map((t) => toRow(t.id, t.name, t))}
        // The page gets a yes or no, not the scope, so what each scope
        // means stays in scopeMaySave (docs/adr/0099).
        connections={connections.map((c) => ({
          ...toRow(c.id, c.clientName, c),
          canSave: scopeMaySave(c.scope),
        }))}
      />
    </ToastProvider>
  );
}

// The browser formats both dates in the reader's time zone (CreatedDate).
function toRow(
  id: string,
  name: string,
  { createdAt, lastUsedAt }: { createdAt: Date; lastUsedAt: Date | null },
) {
  return {
    id,
    name,
    createdAt: createdAt.toISOString(),
    lastUsedAt: lastUsedAt?.toISOString() ?? null,
  };
}
