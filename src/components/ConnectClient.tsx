"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { useConfirmPress } from "@/components/useConfirmPress";
import { useToast } from "@/components/Toaster";
import CreatedDate from "@/components/CreatedDate";
import { useCopy } from "@/components/useCopy";
import { markTried } from "@/components/ThingsToTry";
import { useKeepFocus } from "@/components/useKeepFocus";
import { callApi } from "@/lib/api-client";
import { unavailableButton } from "@/lib/unavailable-button";
import { TOKEN_NAME_MAX } from "@/lib/field-limits";
import { clientSetups, MCP_URL } from "@/lib/mcp-config";
import { SAVE_CHOICE_LABEL } from "@/lib/oauth-server";
import { UNUSED_DAYS } from "@/lib/token-stops";

/** A token or a connected app, as its row on the page shows it. */
type Row = {
  id: string;
  /** The token's name, or the app's own name for itself. */
  name: string;
  createdAt: string;
  /** Null until an MCP request signs in with it (docs/adr/0092). */
  lastUsedAt: string | null;
  /** Whether it may save new snippets (docs/adr/0099, docs/adr/0102). */
  canSave: boolean;
  /**
   * When a token stops from going unused, or stopped (docs/adr/0104). Left
   * out for an app, which goes by its own 30 days and leaves the list then.
   */
  stops?: { at: string; stopped: boolean };
};

/** What a row may do, on its last line. */
const ACCESS = {
  save: "Can search, read, and save",
  read: "Can search and read, not save",
};

/**
 * Make and revoke personal access tokens for MCP clients (docs/adr/0024).
 * A new token is shown once, with what to paste into each client; after
 * that only its name is ever shown again. Below them, the apps connected
 * through OAuth, each with Disconnect (docs/adr/0093).
 */
export default function ConnectClient({
  tokens,
  connections,
  isGuest,
}: {
  tokens: Row[];
  connections: Row[];
  isGuest: boolean;
}) {
  const [created, setCreated] = useState<string | null>(null);
  // Making a token swaps the form for the new token, and Done swaps it back,
  // so the button that was pressed leaves the page either way. Focus goes
  // to what replaced it, the token's Copy or the name field, or a keyboard
  // user is dropped back at the top of the page (docs/adr/0082). Same
  // pattern as the demo checklist's buttons in DashboardClient.
  const swapped = useRef(false);
  const focusIfSwapped = (element: HTMLElement | null) => {
    if (element && swapped.current) {
      swapped.current = false;
      element.focus();
    }
  };
  function swap(token: string | null) {
    swapped.current = true;
    setCreated(token);
  }

  // Getting here is the last line of the demo's checklist (docs/adr/0049).
  useEffect(() => {
    if (isGuest) markTried("connect");
  }, [isGuest]);

  return (
    <main className="min-h-screen text-fg">
      <div className="max-w-3xl mx-auto px-4 py-6 sm:px-6 sm:py-8 space-y-8">
        <div className="flex items-center justify-between gap-4">
          <h1 className="font-display text-2xl font-bold">
            Connect an MCP client
          </h1>
          <Link
            href="/dashboard"
            className="text-sm text-fg-subtle hover:text-fg transition"
          >
            Back to snippets
          </Link>
        </div>

        <p className="text-fg-muted">
          Claude Code, Cursor, and other MCP clients can search and read your
          snippets, and save new ones if you let them. Make a token, paste it
          into the client, and it works as you. Revoke it here when you&apos;re
          done with it.
        </p>
        {/* Apps that speak OAuth find the consent page from /api/mcp's 401
            (docs/adr/0093), so all they need is the address. */}
        <p className="text-fg-muted">
          Some apps, like claude.ai, don&apos;t need a token. Give them{" "}
          <code className="font-mono text-fg wrap-anywhere">{MCP_URL}</code>{" "}
          with no header, and Snippr asks you to Allow them. They show up under
          Connected apps.
        </p>

        {isGuest ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm bg-accent-soft/50 border border-accent-line text-fg-muted rounded-box px-4 py-3">
            <span>
              Demo guests can&apos;t make tokens, since the demo is gone in 24
              hours.
            </span>
            <button
              onClick={() => signOut({ callbackUrl: "/login" })}
              className="text-fg underline underline-offset-4 hover:text-accent-text"
            >
              Sign in to connect a client
            </button>
          </div>
        ) : (
          <>
            {created ? (
              <NewToken
                token={created}
                onDone={() => swap(null)}
                focusRef={focusIfSwapped}
              />
            ) : (
              <CreateToken onCreated={swap} focusRef={focusIfSwapped} />
            )}
            <TokenList tokens={tokens} appsConnected={connections.length > 0} />
            <ConnectionList connections={connections} />
          </>
        )}
      </div>
    </main>
  );
}

function CreateToken({
  onCreated,
  focusRef,
}: {
  onCreated: (token: string) => void;
  focusRef: (element: HTMLElement | null) => void;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  // Ticked to start with, like the consent page: saving is half of what a
  // token is for, and all it can do is add snippets (docs/adr/0102,
  // decision 2).
  const [save, setSave] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError(null);
    startSaving(async () => {
      const result = await callApi<{ token: string }>("/api/tokens", "POST", {
        name,
        save,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      // The new token shows as the list gains its row.
      // Second startTransition: see "The second startTransition" in
      // docs/ARCHITECTURE.md.
      startSaving(() => {
        setName("");
        onCreated(result.data.token);
        router.refresh();
      });
    });
  }

  return (
    <form
      onSubmit={submit}
      className="bg-surface border border-line rounded-panel p-4 space-y-3"
    >
      <label htmlFor="token-name" className="block text-sm text-fg-muted">
        Name it after where it&apos;ll live
      </label>
      <input
        ref={focusRef}
        id="token-name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={TOKEN_NAME_MAX}
        placeholder="Claude Code on my laptop"
        className="w-full bg-page border border-line rounded-box px-3 py-2 text-sm focus:outline-none focus:border-focus"
      />
      {/* The checkbox comes before the button, so someone tabbing through
          meets the choice before the press that settles it. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label
          htmlFor="token-save"
          className="flex items-center gap-2 py-1 text-sm cursor-pointer"
        >
          <input
            type="checkbox"
            id="token-save"
            checked={save}
            onChange={(e) => setSave(e.target.checked)}
            // Enter would make the token from here. Ignored, as on the
            // consent page. Not with its hidden button (ConsentForm.tsx),
            // which would stop Enter in the name field too.
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
            className="size-4 shrink-0 accent-accent cursor-pointer"
          />
          {SAVE_CHOICE_LABEL}
        </label>
        <button
          type="submit"
          // Keeps focus while it saves, and a second press doesn't send the
          // form again (docs/adr/0082).
          {...unavailableButton(saving)}
          className="bg-accent text-accent-fg shadow-press case-control hover:bg-accent-hover aria-disabled:opacity-60 text-sm font-medium rounded-box px-4 py-2 transition"
        >
          {saving ? "Making..." : "Make a token"}
        </button>
      </div>
      <p className="text-xs text-fg-subtle">
        A token stops working once it goes {UNUSED_DAYS} days without being
        used.
      </p>
      {error && (
        <p role="alert" className="text-sm text-danger-text">
          {error}
        </p>
      )}
    </form>
  );
}

function NewToken({
  token,
  onDone,
  focusRef,
}: {
  token: string;
  onDone: () => void;
  focusRef: (element: HTMLElement | null) => void;
}) {
  return (
    <section className="bg-surface border border-accent-line rounded-panel p-4 space-y-4">
      <div className="space-y-1">
        <h2 className="font-semibold">Here&apos;s your token</h2>
        <p className="text-sm text-fg-subtle">
          Copy it now. Snippr only keeps a fingerprint of it, so it can&apos;t
          show it to you again.
        </p>
      </div>
      <CopyBlock text={token} label="token" buttonRef={focusRef} />
      {clientSetups(token).map((setup) => (
        <div key={setup.client} className="space-y-2">
          <h3 className="text-sm font-medium">{setup.client}</h3>
          <p className="text-sm text-fg-subtle">{setup.where}</p>
          <CopyBlock text={setup.text} label={`${setup.client} setup`} />
        </div>
      ))}
      <button
        onClick={onDone}
        className="text-sm text-fg-muted hover:text-fg bg-surface-raised rounded-box px-4 py-2 transition"
      >
        Done
      </button>
    </section>
  );
}

function CopyBlock({
  text,
  label,
  buttonRef,
}: {
  text: string;
  label: string;
  buttonRef?: (element: HTMLElement | null) => void;
}) {
  const { copy, copied } = useCopy(text);
  return (
    <div className="relative">
      <pre className="bg-code border border-line rounded-box p-3 pr-20 text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all">
        {text}
      </pre>
      <button
        ref={buttonRef}
        onClick={copy}
        aria-label={`Copy ${label}`}
        className="absolute top-2 right-2 text-xs text-fg-muted hover:text-fg bg-surface-raised rounded-chip px-2 py-1"
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

/** What removing a row says and where it goes: Revoke or Disconnect. */
type Removal = {
  url: string;
  verb: string;
  confirm: string;
  busy: string;
  /** The toast once it's gone. */
  done: string;
};

const REVOKE: Removal = {
  url: "/api/tokens",
  verb: "Revoke",
  confirm: "Confirm revoke",
  busy: "Revoking...",
  done: "Token revoked. Anything using it is signed out.",
};

const DISCONNECT: Removal = {
  url: "/api/connections",
  verb: "Disconnect",
  confirm: "Confirm disconnect",
  busy: "Disconnecting...",
  done: "App disconnected. It has to ask again before it can get back in.",
};

function TokenList({
  tokens,
  appsConnected,
}: {
  tokens: Row[];
  appsConnected: boolean;
}) {
  return (
    <RemovableList
      heading="Your tokens"
      // Only true while no app is connected either.
      empty={
        appsConnected
          ? "None yet."
          : "None yet. Nothing outside this browser can reach your snippets."
      }
      made="Made"
      removal={REVOKE}
      rows={tokens}
    />
  );
}

/**
 * Apps connected through OAuth, each from one press of Allow on the consent
 * page (docs/adr/0093, docs/adr/0094). The same app on two machines is two
 * rows, so each row's dates are read out with its button, followed by
 * whether it can save.
 */
function ConnectionList({ connections }: { connections: Row[] }) {
  return (
    <RemovableList
      heading="Connected apps"
      empty="None. An app that asks to use your snippets shows up here once you press Allow."
      made="Connected"
      removal={DISCONNECT}
      rows={connections}
    />
  );
}

function RemovableList({
  heading,
  empty,
  made,
  removal,
  rows,
}: {
  heading: string;
  empty: string;
  made: string;
  removal: Removal;
  rows: Row[];
}) {
  // A removed row leaves, and its button with it. Focus goes to the next
  // row's button, or the heading once none are left (docs/adr/0082). Each
  // list keeps its own, so emptying one never sends focus to the other.
  const listRef = useKeepFocus<HTMLElement>(rows.map((r) => r.id));
  return (
    <section ref={listRef} className="space-y-3">
      <h2 tabIndex={-1} data-focus-fallback="page" className="font-semibold">
        {heading}
      </h2>
      {rows.length === 0 ? (
        <p className="text-sm text-fg-subtle">{empty}</p>
      ) : (
        <ul className="divide-y divide-line border border-line rounded-panel">
          {rows.map((row) => (
            <RemovableItem
              key={row.id}
              row={row}
              made={made}
              removal={removal}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Two-step remove, like a snippet's delete: the first press arms it. */
function RemovableItem({
  row,
  made,
  removal,
}: {
  row: Row;
  made: string;
  removal: Removal;
}) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirmPress();
  const datesId = useId();
  const stopsId = useId();
  const accessId = useId();
  const [error, setError] = useState<string | null>(null);
  const [removing, startRemoving] = useTransition();

  function press() {
    if (removing) return;
    if (!confirm.press()) return;
    setError(null);
    startRemoving(async () => {
      const result = await callApi(removal.url, "DELETE", { id: row.id });
      if (!result.ok) {
        confirm.disarm();
        setError(result.error);
        return;
      }
      // The toast and the row leaving land in the same render.
      // Second startTransition: see "The second startTransition" in
      // docs/ARCHITECTURE.md.
      startRemoving(() => {
        toast(removal.done);
        router.refresh();
      });
    });
  }

  const label = removing
    ? removal.busy
    : confirm.armed
      ? removal.confirm
      : removal.verb;

  return (
    <li
      data-focus-item={row.id}
      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
    >
      <div className="min-w-0">
        <p className="text-sm truncate">{row.name}</p>
        <p id={datesId} className="text-xs text-fg-subtle">
          {made} <CreatedDate iso={row.createdAt} /> ·{" "}
          {row.lastUsedAt ? (
            <>
              Last used <CreatedDate iso={row.lastUsedAt} />
            </>
          ) : (
            "Never used"
          )}
        </p>
        {row.stops && (
          <p
            id={stopsId}
            className={`text-xs ${row.stops.stopped ? "text-danger-text" : "text-fg-subtle"}`}
          >
            {row.stops.stopped ? (
              <>
                Stopped working <CreatedDate iso={row.stops.at} />
              </>
            ) : (
              <>
                Stops working <CreatedDate iso={row.stops.at} /> unless
                it&apos;s used
              </>
            )}
          </p>
        )}
        {/* A stopped token can't do anything, so it doesn't say it can. */}
        {!row.stops?.stopped && (
          <p id={accessId} className="text-xs text-fg-subtle">
            {row.canSave ? ACCESS.save : ACCESS.read}
          </p>
        )}
        {error && (
          <p role="alert" className="text-xs text-danger-text mt-1">
            {error}
          </p>
        )}
      </div>
      <button
        // Keeps focus while it works (docs/adr/0082).
        onClick={press}
        {...unavailableButton(removing)}
        data-focus-primary
        // The visible label plus which row, so a screen reader hears both.
        // The dates follow as its description, which tells apart two rows
        // with the same name, then when it stops, and then what it may do,
        // so the choice to remove it is heard with the reason someone might.
        // An id whose line isn't there is skipped.
        aria-label={`${label} ${row.name}`}
        aria-describedby={`${datesId} ${stopsId} ${accessId}`}
        className={`text-xs rounded-box px-3 py-1.5 transition ${
          confirm.armed
            ? "bg-danger hover:bg-danger-hover text-danger-fg"
            : "text-fg-muted hover:text-fg bg-surface-raised"
        }`}
      >
        {label}
      </button>
    </li>
  );
}
