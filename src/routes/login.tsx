import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { ArrowRight, LockKeyhole, ShieldCheck } from "lucide-react";
import { authClient, authEnabled } from "@/lib/auth/client";
import { useCurrentUserState } from "@/lib/auth/use-current-user";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Scalper EA — Log in" }] }),
  component: LoginPage,
});

type FormMode = "sign-in" | "sign-up";

function getReturnTo(): string {
  const candidate = new URLSearchParams(window.location.search).get("next") ?? "/";
  try {
    const destination = new URL(candidate, window.location.origin);
    const allowedPaths = new Set(["/", "/fbs", "/vantex", "/vantex/access"]);
    if (destination.origin !== window.location.origin || !allowedPaths.has(destination.pathname)) {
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
        setError(
          result.error.message ?? "Authentication failed. Check your details and try again.",
        );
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
    <main className="vantex-login-shell grid min-h-dvh place-items-center overflow-hidden px-4 py-8 text-ink">
      <div className="vantex-login-orbit vantex-login-orbit-one" aria-hidden="true" />
      <div className="vantex-login-orbit vantex-login-orbit-two" aria-hidden="true" />
      <section className="vantex-login-card relative w-full max-w-md overflow-hidden rounded-[1.65rem] border border-line bg-panel p-5 shadow-2xl sm:p-8">
        <div className="vantex-login-card-glow" aria-hidden="true" />
        <header className="relative space-y-3">
          <div className="flex items-center gap-3">
            <span className="vantex-login-brand">
              <img
                alt=""
                aria-hidden="true"
                className="size-9 rounded-md object-cover"
                src="/vantex-login-logo.png"
              />
            </span>
            <div>
              <p className="font-mono text-[0.65rem] uppercase tracking-[0.22em] text-accent">
                VANTEX AI · SCALPER EA
              </p>
              <p className="mt-1 text-[0.62rem] uppercase tracking-[0.14em] text-mute">
                Secure trading access
              </p>
            </div>
          </div>
          <div className="border-t border-line/70 pt-4">
            <h1 className="text-[1.75rem] font-semibold tracking-tight">
              {user ? "Account connected" : mode === "sign-up" ? "Create your account" : "Welcome back"}
            </h1>
            <p className="mt-2 text-sm leading-6 text-mute">
              Sign in to your account to continue to the VANTEX access-code step.
            </p>
          </div>
        </header>

        {isPending ? (
          <div className="vantex-login-status mt-6" role="status">
            <span className="vantex-login-spinner" aria-hidden="true" />
            Checking your account…
          </div>
        ) : user ? (
          <button
            onClick={() => window.location.assign(getReturnTo())}
            className="vantex-login-submit mt-6"
            type="button"
          >
            <span>Continue to app</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </button>
        ) : !authEnabled ? (
          <div className="vantex-login-status mt-6 text-down" role="alert">
            Account sign-in is currently unavailable.
          </div>
        ) : (
          <>
            <form className="relative mt-6 space-y-4" onSubmit={(event) => void submit(event)}>
              {mode === "sign-up" ? (
                <label className="vantex-login-field block">
                  <span>Name</span>
                  <input
                    autoComplete="name"
                    maxLength={100}
                    onChange={(event) => setName(event.currentTarget.value)}
                    required
                    value={name}
                  />
                </label>
              ) : null}
              <label className="vantex-login-field block">
                <span>Email</span>
                <input
                  autoComplete="email"
                  onChange={(event) => setEmail(event.currentTarget.value)}
                  required
                  type="email"
                  value={email}
                />
              </label>
              <label className="vantex-login-field block">
                <span>Password</span>
                <input
                  autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
                  minLength={8}
                  onChange={(event) => setPassword(event.currentTarget.value)}
                  required
                  type="password"
                  value={password}
                />
              </label>
              {error ? (
                <p
                  role="alert"
                  className="rounded-md border border-down/40 bg-down/10 px-3 py-2 text-sm text-down"
                >
                  {error}
                </p>
              ) : null}
              <button
                className="vantex-login-submit"
                disabled={submitting}
                type="submit"
              >
                <span>{submitting ? "Working…" : mode === "sign-up" ? "Create account" : "Continue"}</span>
                {submitting ? (
                  <span className="vantex-login-spinner" aria-hidden="true" />
                ) : (
                  <ArrowRight className="size-4" aria-hidden="true" />
                )}
              </button>
            </form>
            <p className="relative mt-5 text-center text-xs text-mute">
              {mode === "sign-up" ? "Already registered?" : "New to the shared account?"}{" "}
              <button
                className="font-semibold text-accent"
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
        <div className="vantex-login-trust relative mt-5">
          <ShieldCheck className="size-3.5" aria-hidden="true" />
          <span>Encrypted session</span>
          <i />
          <LockKeyhole className="size-3" aria-hidden="true" />
          <span>Protected access</span>
        </div>
      </section>
    </main>
  );
}
