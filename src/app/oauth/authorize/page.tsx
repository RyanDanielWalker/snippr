import type { Metadata } from "next";
import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import ConsentForm, { GuestSignIn } from "@/components/ConsentForm";
import { authOptions } from "@/lib/auth";
import {
  CONNECTION_CAP,
  checkRequest,
  readConsentParams,
  returnHost,
  type AuthorizeRequest,
} from "@/lib/oauth-authorize";
import { testClientHost, type ClientRefusal } from "@/lib/oauth-clients";
import { AUTHORIZE_PATH, oauthServer, scopeMaySave } from "@/lib/oauth-server";
import { oauthStore } from "@/lib/oauth-store";
import { loginPath } from "@/lib/return-path";

export const metadata: Metadata = {
  title: "Connect an app",
  robots: { index: false },
};

/**
 * "Allow Claude Code to use your snippets?" An app sends you here to connect
 * through OAuth (see docs/adr/0093). The rules live in
 * src/lib/oauth-authorize.ts, and the buttons in answer-oauth-request.ts.
 */
export default async function AuthorizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) {
    for (const one of [value ?? []].flat()) params.append(name, one);
  }
  // The whole address, so signing in or trying again keeps saving unticked.
  // Everything else gets only the app's part of it.
  const thisPage = `${AUTHORIZE_PATH}?${params}`;
  const { request: appRequest, saveTicked } = readConsentParams(params);

  // Who you are comes before the request, so a stranger can't make Snippr
  // fetch anything.
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect(loginPath(thisPage));
  if (session.user.isGuest) {
    return (
      <Panel title="The demo can't connect apps.">
        <p className="text-fg-muted">
          It&apos;s gone in 24 hours, and the connection would go with it. Sign
          in with a real account and you&apos;ll come straight back here.
        </p>
        <GuestSignIn loginPath={loginPath(thisPage)} />
      </Panel>
    );
  }

  const checked = await checkRequest(
    {
      fetch,
      server: oauthServer(process.env),
      testClientHost: testClientHost(process.env),
    },
    appRequest,
  );
  if (checked.kind === "send-back") redirect(checked.url);
  if (checked.kind === "refused") {
    return <Refused {...checked} tryAgain={thisPage} />;
  }

  const { request } = checked;
  const name = request.client.name;
  const asksToSave = scopeMaySave(request.scope);
  const connected = await oauthStore.count(session.user.id, new Date());
  if (connected >= CONNECTION_CAP) {
    return (
      <Panel title={`You've hit the ${CONNECTION_CAP} connected app limit.`}>
        <p className="text-fg-muted">
          Disconnect one on the{" "}
          <a href="/connect" target="_blank" className={link}>
            Connect page
          </a>{" "}
          (it opens in a new tab), then{" "}
          <a href={thisPage} className={link}>
            try {name} again
          </a>
          .
        </p>
        <ConsentForm request={appRequest.toString()} atLimit />
      </Panel>
    );
  }

  return (
    <Panel title={`Allow ${name} to use your snippets?`}>
      <div className="space-y-3 text-fg-muted">
        <p>
          It can search your snippets and read them. It can&apos;t{" "}
          {asksToSave ? "edit or delete" : "save, edit, or delete"} any. You can
          disconnect it any time on the{" "}
          <a href="/connect" target="_blank" className={link}>
            Connect page
          </a>{" "}
          (it opens in a new tab).
        </p>
        <p>{whereItGoes(request)}</p>
      </div>
      <ConsentForm
        request={appRequest.toString()}
        offerSave={asksToSave}
        saveTicked={saveTicked}
      />
      {session.user.email && (
        <p className="text-sm text-fg-subtle wrap-anywhere">
          Signed in as {session.user.email}
        </p>
      )}
    </Panel>
  );
}

const link = "text-fg underline underline-offset-4 hover:text-accent-text";

/** The MCP spec requires showing where the answer will be sent. */
function whereItGoes({ redirectUri }: AuthorizeRequest): ReactNode {
  const host = returnHost(redirectUri);
  if (host === null) {
    return "It will send you back to a program on this computer. If you didn't just start connecting one, press Deny.";
  }
  return (
    <>
      It will send you back to{" "}
      <strong className="text-fg wrap-anywhere">{host}</strong>.
    </>
  );
}

const REFUSALS: Record<ClientRefusal, string> = {
  "invalid-client-id":
    "The link that brought you here doesn't name an app in a way Snippr can check. Start again from the app.",
  "untrusted-host":
    "Snippr doesn't know this app, so it can't connect this way. If the app lets you paste a token, you can make one on the Connect page.",
  unreachable:
    "Snippr couldn't look the app up just now. Give it a minute and try again.",
  "invalid-document":
    "Snippr looked the app up, and what it says about itself doesn't add up.",
  "invalid-redirect-uri":
    "The link asked Snippr to send you somewhere the app doesn't list as its own. If someone gave you that link, don't trust it.",
};

function Refused({
  reason,
  clientId,
  tryAgain,
}: {
  reason: ClientRefusal;
  clientId: string;
  tryAgain: string;
}) {
  return (
    <Panel title="Snippr can't connect this app.">
      <p className="text-fg-muted">{REFUSALS[reason]}</p>
      <p className="flex flex-wrap justify-center gap-4 text-sm">
        {reason === "unreachable" && (
          <a href={tryAgain} className={link}>
            Try again
          </a>
        )}
        {reason === "untrusted-host" && (
          <Link href="/connect" className={link}>
            Connect page
          </Link>
        )}
        <Link href="/dashboard" className={link}>
          Back to snippets
        </Link>
      </p>
      {clientId && (
        <p className="text-xs text-fg-subtle">
          App:{" "}
          <code className="font-mono wrap-anywhere">
            {clientId.slice(0, 300)}
          </code>
        </p>
      )}
    </Panel>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="min-h-screen flex items-center justify-center">
      <div className="text-center space-y-6 max-w-md px-4 py-8">
        <h1 className="font-display text-2xl font-bold text-fg wrap-anywhere">
          {title}
        </h1>
        {children}
      </div>
    </main>
  );
}
