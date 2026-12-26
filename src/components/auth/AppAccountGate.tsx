import { useEffect, type ReactNode } from "react";
import { useCurrentUserState } from "@/lib/auth/use-current-user";

export function AppAccountGate({ children, returnTo }: { children: ReactNode; returnTo: string }) {
  const { user, isPending } = useCurrentUserState();
  const signInUrl = `/login?next=${encodeURIComponent(returnTo)}`;
  if (isPending) {
    return (
      <main className="grid min-h-dvh place-items-center bg-desk px-4 py-8 text-ink">
        <p className="text-sm text-mute" role="status">
          Checking your account…
        </p>
      </main>
    );
  }
  if (!user) return <LoginRedirect href={signInUrl} />;
  return <>{children}</>;
}

function LoginRedirect({ href }: { href: string }) {
  useEffect(() => {
    window.location.replace(href);
  }, [href]);

  return (
    <main className="grid min-h-dvh place-items-center bg-desk px-4 py-8 text-ink">
      <p className="text-sm text-mute" role="status">
        Opening sign in…
      </p>
    </main>
  );
}
