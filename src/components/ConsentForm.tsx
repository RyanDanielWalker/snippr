"use client";

import { signOut } from "next-auth/react";
import { useFormStatus } from "react-dom";
import { allowAction, denyAction } from "@/app/actions/answer-oauth-request";
import { SAVE_CHOICE_LABEL } from "@/lib/oauth-server";
import { unavailableButton } from "@/lib/unavailable-button";

const primary =
  "bg-inverse text-inverse-fg shadow-press case-control px-6 py-3 rounded-box font-medium hover:bg-inverse-hover transition aria-disabled:opacity-60";
const secondary =
  "border border-line-strong text-fg case-control px-6 py-3 rounded-box font-medium hover:border-fg-subtle transition aria-disabled:opacity-60";

/**
 * Allow and Deny on the consent page. `request` is the app's request, as the
 * text after the `?`, and the action checks it again. `offerSave` adds the
 * checkbox that decides whether the app may save, for an app that asked to.
 * `saveTicked` is false when it was unticked for an Allow that has to be tried
 * again.
 * At the limit there's no Allow, and Deny becomes Cancel, which tells the app
 * the same thing.
 */
export default function ConsentForm({
  request,
  offerSave = false,
  saveTicked = true,
  atLimit = false,
}: {
  request: string;
  offerSave?: boolean;
  saveTicked?: boolean;
  atLimit?: boolean;
}) {
  return (
    <form className="space-y-6">
      {/* Enter in the checkbox presses the form's first submit button, which
          would be Deny. So this one comes first, and pressing it does nothing:
          "dialog" means close the dialog around the form, and there isn't one.
          It works before JavaScript has loaded. `disabled` wouldn't do,
          because Chrome skips a disabled button and presses Deny. Allow first
          would be worse: Enter would give access. */}
      {offerSave && <button type="submit" formMethod="dialog" hidden />}
      <input type="hidden" name="request" value={request} />
      {offerSave && (
        <label
          htmlFor="consent-save"
          className="flex w-fit mx-auto items-center gap-3 py-1 text-fg cursor-pointer"
        >
          {/* Ticked to start with: the app asked to save, and all it can do
              with that is add snippets (docs/adr/0099, decision 2). */}
          <input
            type="checkbox"
            id="consent-save"
            name="save"
            defaultChecked={saveTicked}
            className="size-5 shrink-0 accent-inverse cursor-pointer"
          />
          {SAVE_CHOICE_LABEL}
        </label>
      )}
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Buttons atLimit={atLimit} />
      </div>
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
