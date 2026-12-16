import type { ReactNode } from "react";
import { SignInGate } from "@/lib/auth/gates";

export function AppAccountGate({
  children,
  returnTo,
}: {
  children: ReactNode;
  returnTo: string;
}) {
  const signInUrl = `/login?next=${encodeURIComponent(returnTo)}`;
  return (
    <SignInGate
      fallback={
        <main className="grid min-h-dvh place-items-center bg-desk px-4 py-8 text-ink">
          <section className="w-full max-w-md space-y-4 rounded-lg border border-line bg-panel p-6 shadow-xl">
            <p className="font-mono text-data uppercase tracking-widest text-mute">
              Shared paper account
            </p>
            <h1 className="text-xl font-semibold">Sign in to see your trades</h1>
            <p className="text-sm leading-6 text-mute">
              Create or sign in to your account in Vantex first. Then use the same
              email and password in FBS and MetaTrader 5.
            </p>
            <a
              href={signInUrl}
              className="flex min-h-11 items-center justify-center rounded-md bg-accent px-4 py-2 text-sm font-semibold text-on-accent transition-colors hover:brightness-110"
            >
              Sign in or create account
            </a>
          </section>
        </main>
      }
    >
      {children}
    </SignInGate>
  );
}
