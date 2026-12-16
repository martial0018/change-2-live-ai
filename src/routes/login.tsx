import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { authClient, authEnabled } from "@/lib/auth/client";
import { useCurrentUserState } from "@/lib/auth/use-current-user";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Shared Paper Account" }] }),
  component: LoginPage,
});

type FormMode = "sign-in" | "sign-up";

function getReturnTo(): string {
  const candidate = new URLSearchParams(window.location.search).get("next") ?? "/";
  try {
    const destination = new URL(candidate, window.location.origin);
    const allowedPaths = new Set(["/", "/fbs", "/vantex"]);
    if (
      destination.origin !== window.location.origin ||
      !allowedPaths.has(destination.pathname)
    ) {
      return "/";
    }
    return `${destination.pathname}${destination.search}`;
  } catch {
    return "/";
  }
}

function LoginPage() {
  const { user, isPending } = useCurrentUserState();
  const [mode, setMode] = useState<FormMode>("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result =
        mode === "sign-up"
          ? await authClient.signUp.email({ name: name.trim(), email: email.trim(), password })
          : await authClient.signIn.email({ email: email.trim(), password });
      if (result.error) {
        setError(result.error.message ?? "Authentication failed. Check your details and try again.");
        return;
      }
      window.location.assign(getReturnTo());
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Authentication failed. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-desk px-4 py-8 text-ink">
      <section className="w-full max-w-md space-y-5 rounded-lg border border-line bg-panel p-6 shadow-xl sm:p-8">
        <header className="space-y-2">
          <p className="font-mono text-data uppercase tracking-widest text-mute">
            Change 2 Live · Trading
          </p>
          <h1 className="text-2xl font-semibold">
            {user ? "Account connected" : mode === "sign-up" ? "Create your account" : "Welcome back"}
          </h1>
          <p className="text-sm leading-6 text-mute">
            One private paper account shares your balance, open trades, orders, and history
            across Vantex, FBS, and MetaTrader 5. Start with Vantex to bring its current
            paper account into sync.
          </p>
        </header>

        {isPending ? (
          <p role="status" className="text-sm text-mute">
            Checking your account…
          </p>
        ) : user ? (
          <button
            onClick={() => window.location.assign(getReturnTo())}
            className="flex min-h-11 items-center justify-center rounded-md bg-accent px-4 py-2 text-sm font-semibold text-on-accent transition-colors hover:brightness-110"
            type="button"
          >
            Continue to app
          </button>
        ) : !authEnabled ? (
          <p role="alert" className="text-sm text-down">
            Account sign-in is currently unavailable.
          </p>
        ) : (
          <>
            <form className="space-y-4" onSubmit={(event) => void submit(event)}>
              {mode === "sign-up" ? (
                <label className="block space-y-1.5 text-sm">
                  <span className="text-mute">Name</span>
                  <input
                    autoComplete="name"
                    className="min-h-11 w-full rounded-md border border-line bg-desk px-3 outline-none transition-colors focus:border-accent"
                    maxLength={100}
                    onChange={(event) => setName(event.currentTarget.value)}
                    required
                    value={name}
                  />
                </label>
              ) : null}
              <label className="block space-y-1.5 text-sm">
                <span className="text-mute">Email</span>
                <input
                  autoComplete="email"
                  className="min-h-11 w-full rounded-md border border-line bg-desk px-3 outline-none transition-colors focus:border-accent"
                  onChange={(event) => setEmail(event.currentTarget.value)}
                  required
                  type="email"
                  value={email}
                />
              </label>
              <label className="block space-y-1.5 text-sm">
                <span className="text-mute">Password</span>
                <input
                  autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
                  className="min-h-11 w-full rounded-md border border-line bg-desk px-3 outline-none transition-colors focus:border-accent"
                  minLength={8}
                  onChange={(event) => setPassword(event.currentTarget.value)}
                  required
                  type="password"
                  value={password}
                />
              </label>
              {error ? (
                <p role="alert" className="rounded-md border border-down/40 bg-down/10 px-3 py-2 text-sm text-down">
                  {error}
                </p>
              ) : null}
              <button
                className="min-h-11 w-full rounded-md bg-accent px-4 py-2 text-sm font-semibold text-on-accent transition-colors hover:brightness-110 disabled:cursor-wait disabled:opacity-60"
                disabled={submitting}
                type="submit"
              >
                {submitting
                  ? "Working…"
                  : mode === "sign-up"
                    ? "Create account"
                    : "Sign in"}
              </button>
            </form>
            <p className="text-center text-sm text-mute">
              {mode === "sign-up" ? "Already registered?" : "New to the shared account?"}{" "}
              <button
                className="font-medium text-ink underline underline-offset-4"
                onClick={() => {
                  setError(null);
                  setMode(mode === "sign-up" ? "sign-in" : "sign-up");
                }}
                type="button"
              >
                {mode === "sign-up" ? "Sign in" : "Create account"}
              </button>
            </p>
          </>
        )}
      </section>
    </main>
  );
}
