import type { Metadata } from "next";
import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { returnPath } from "@/lib/return-path";
import { signInErrorMessage } from "@/lib/sign-in-errors";
import LoginButton from "@/components/LoginButton";
import { Wordmark } from "@/components/LogoMark";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string | string[];
    returnTo?: string | string[];
  }>;
}) {
  const { error, returnTo } = await searchParams;
  // The consent page sends you here and wants you back (docs/adr/0093).
  const next = returnPath(returnTo);

  const session = await getServerSession(authOptions);
  if (session) redirect(next);

  const errorMessage = signInErrorMessage(error);

  return (
    <main className="min-h-screen flex items-center justify-center">
      <div className="text-center space-y-6 max-w-sm px-4">
        <h1 className="text-4xl text-fg">
          <Link href="/" className="hover:text-fg-muted transition">
            <Wordmark />
          </Link>
        </h1>
        <p className="text-fg-subtle">
          Your personal manager for code snippets and AI prompts
        </p>
        {errorMessage && (
          <p
            role="alert"
            className="text-sm text-danger-text bg-danger-soft/60 border border-danger-line rounded-box px-4 py-3"
          >
            {errorMessage}
          </p>
        )}
        <LoginButton returnTo={next} />
      </div>
    </main>
  );
}
