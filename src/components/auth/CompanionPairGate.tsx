import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { redeemCompanionPairingCode } from "@/lib/terminal/shared-account.functions";
import {
  clearCompanionCredential,
  getCompanionCredential,
  INVALID_COMPANION_CODE,
  setCompanionCredential,
  type CompanionApp,
} from "@/lib/terminal/companion-auth";

export function CompanionPairGate({
  app,
  children,
}: {
  app: CompanionApp;
  children: ReactNode;
}) {
  const [credential, setCredential] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    try {
      setCredential(getCompanionCredential(app));
    } catch {
      setError("This app cannot access local storage. Enable app storage to pair it.");
    } finally {
      setChecking(false);
    }

    const expireConnection = () => {
      clearCompanionCredential(app);
      setCredential(null);
      setError("This app needs to be paired again from Vantex.");
    };
    window.addEventListener(`companion-auth-invalid:${app}`, expireConnection);
    return () =>
      window.removeEventListener(`companion-auth-invalid:${app}`, expireConnection);
  }, [app]);

  const pair = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const newCredential = await redeemCompanionPairingCode({
        data: { app, code: code.trim() },
      });
      setCompanionCredential(app, newCredential);
      setCredential(newCredential);
    } catch (pairError) {
      setError(pairError instanceof Error ? pairError.message : INVALID_COMPANION_CODE);
    } finally {
      setPending(false);
    }
  };

  if (checking) return null;
  if (credential) return <>{children}</>;

  return (
    <main className="grid min-h-dvh place-items-center bg-desk px-4 py-8 text-ink">
      <section className="w-full max-w-md space-y-5 rounded-lg border border-line bg-panel p-6 shadow-xl">
        <div>
          <p className="font-mono text-data uppercase tracking-widest text-mute">
            Secure companion connection
          </p>
          <h1 className="mt-2 text-xl font-semibold">Connect to your Vantex account</h1>
          <p className="mt-2 text-sm leading-6 text-mute">
            Sign in only in Vantex. Generate a pairing code there, then enter it here. The same
            code can connect FBS and Meridian once each; it expires after 10 minutes.
          </p>
        </div>
        <form className="space-y-3" onSubmit={(event) => void pair(event)}>
          <label className="block text-sm font-medium" htmlFor={`${app}-pairing-code`}>
            Vantex pairing code
          </label>
          <input
            id={`${app}-pairing-code`}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            required
            maxLength={43}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="Paste the 43-character code"
            className="min-h-12 w-full rounded-md border border-line bg-desk px-3 font-mono text-sm text-ink placeholder:text-mute"
          />
          {error ? (
            <p role="alert" className="text-sm leading-5 text-down">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={pending || code.trim().length !== 43}
            className="min-h-11 w-full rounded-md bg-accent px-4 py-2 text-sm font-semibold text-on-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pending ? "Connecting…" : "Connect this app"}
          </button>
        </form>
      </section>
    </main>
  );
}
