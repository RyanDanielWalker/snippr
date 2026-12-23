"use server";

import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { answerRequest, type ConsentAnswer } from "@/lib/oauth-authorize";
import { testClientHost } from "@/lib/oauth-clients";
import { oauthServer } from "@/lib/oauth-server";
import { oauthStore } from "@/lib/oauth-store";

/**
 * The consent page's Allow and Deny (see docs/adr/0093). Server Actions for
 * the same reason as "Try the demo": Next.js checks that the request came
 * from our own pages (Origin against Host), so another site can't press
 * Allow for you. The rules live in src/lib/oauth-authorize.ts.
 */

export async function allowAction(form: FormData) {
  // A browser sends nothing for an unticked checkbox, so a missing field is
  // someone saying no to saving. A broken or hand-made form gets the same.
  await answer(form, { allow: true, save: form.has("save") });
}

export async function denyAction(form: FormData) {
  await answer(form, { allow: false });
}

async function answer(form: FormData, choice: ConsentAnswer) {
  const request = form.get("request");
  const next = await answerRequest(
    {
      fetch,
      server: oauthServer(process.env),
      store: oauthStore,
      testClientHost: testClientHost(process.env),
    },
    await currentUser(),
    new URLSearchParams(typeof request === "string" ? request : ""),
    choice,
  );
  redirect(next);
}
