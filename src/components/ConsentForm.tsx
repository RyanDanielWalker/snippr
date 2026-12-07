"use client";

import { signOut } from "next-auth/react";
import { useFormStatus } from "react-dom";
import { allowAction, denyAction } from "@/app/actions/answer-oauth-request";
import { unavailableButton } from "@/lib/unavailable-button";

const primary =
  "bg-inverse text-inverse-fg shadow-press case-control px-6 py-3 rounded-box font-medium hover:bg-inverse-hover transition aria-disabled:opacity-60";
const secondary =
  "border border-line-strong text-fg case-control px-6 py-3 rounded-box font-medium hover:border-fg-subtle transition aria-disabled:opacity-60";

/**
 * Allow and Deny on the consent page. `request` is the app's request, as the
 * text after the `?`, and the action checks it again. At the limit there's
 * no Allow, and Deny becomes Cancel, which tells the app the same thing.
 */
export default function ConsentForm({
  request,
  atLimit = false,
}: {
  request: string;
  atLimit?: boolean;
}) {
  return (
    <form className="flex flex-wrap items-center justify-center gap-3">
      <input type="hidden" name="request" value={request} />
      <Buttons atLimit={atLimit} />
    </form>
  );
}

function Buttons({ atLimit }: { atLimit: boolean }) {
  // Both go quiet while either is being sent, so a second press can't make
  // a second connection.
  const { pending } = useFormStatus();
  return (
    <>
      <button
        type="submit"
        formAction={denyAction}
        {...unavailableButton(pending)}
        className={secondary}
      >
        {atLimit ? "Cancel" : "Deny"}
      </button>
      {!atLimit && (
        <button
          type="submit"
          formAction={allowAction}
          {...unavailableButton(pending)}
          className={primary}
        >
          Allow
        </button>
      )}
    </>
  );
}

/** A demo guest has to leave the demo before they can sign in. */
export function GuestSignIn({ loginPath }: { loginPath: string }) {
  return (
    <button
      type="button"
      onClick={() => signOut({ callbackUrl: loginPath })}
      className={primary}
    >
      Leave the demo and sign in
    </button>
  );
}
