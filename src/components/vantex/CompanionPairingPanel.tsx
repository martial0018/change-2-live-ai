import { useState } from "react";
import { Check, ChevronDown, Copy, Link2, RotateCw, Unlink } from "lucide-react";
import {
  createCompanionPairingCode,
  revokeCompanionAppAccess,
} from "@/lib/terminal/shared-account.functions";
import type { CompanionApp } from "@/lib/terminal/companion-auth";

const companionNames: Record<CompanionApp, string> = {
  fbs: "FBS",
  meridian: "Meridian",
};

export function CompanionPairingPanel() {
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);

  const createCode = async () => {
    setPending(true);
    setError("");
    setMessage("");
    setCopied(false);
    try {
      setCode(await createCompanionPairingCode());
    } catch (createError) {
      setError(
        createError instanceof Error
          ? createError.message
          : "Unable to generate a pairing code.",
      );
    } finally {
      setPending(false);
    }
  };

  const copyCode = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setMessage("Code copied. Enter it in FBS and Meridian within 10 minutes.");
      setError("");
    } catch {
      setMessage("Clipboard access is unavailable. Select and copy the code manually.");
    }
  };

  const revoke = async (app: CompanionApp) => {
    setPending(true);
    setError("");
    setMessage("");
    try {
      await revokeCompanionAppAccess({ data: app });
      setMessage(`${companionNames[app]} access revoked. Generate a new code to reconnect it.`);
    } catch (revokeError) {
      setError(
        revokeError instanceof Error
          ? revokeError.message
          : `Unable to revoke ${companionNames[app]} access.`,
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="rounded-2xl border border-line bg-panel p-5 md:p-6">
      <button
        aria-expanded={expanded}
        className="flex w-full items-start gap-3 text-left"
        onClick={() => setExpanded((current) => !current)}
        type="button"
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent/15 text-accent">
          <Link2 className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">Vantex AI Scalper EA</h2>
          {expanded ? (
            <p className="mt-1 text-sm leading-5 text-mute">
              Generate one private code and enter it once in each companion app. It expires in 10
              minutes, works once per app, and never shares your Vantex sign-in.
            </p>
          ) : null}
        </div>
        <ChevronDown
          aria-hidden="true"
          className={`mt-1 size-5 shrink-0 text-mute transition-transform duration-200 ${expanded ? "rotate-180" : ""}`}
        />
      </button>
      {expanded ? (
        <>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() => void createCode()}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-on-accent disabled:opacity-50"
        >
          <RotateCw className="size-4" aria-hidden="true" />
          {pending ? "Working…" : code ? "Generate a new code" : "Generate pairing code"}
        </button>
        {code ? (
          <button
            type="button"
            onClick={() => void copyCode()}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line px-4 py-2 text-sm font-medium hover:bg-raised"
          >
            {copied ? (
              <Check className="size-4" aria-hidden="true" />
            ) : (
              <Copy className="size-4" aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy code"}
          </button>
        ) : null}
      </div>
      {code ? (
        <div className="mt-3 rounded-lg border border-line bg-desk p-3">
          <p className="break-all font-mono text-sm leading-6 text-ink" aria-label="Pairing code">
            {code}
          </p>
        </div>
      ) : null}
      {message ? <p role="status" className="mt-3 text-sm text-up">{message}</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm text-down">{error}</p> : null}
      <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
        {(["fbs", "meridian"] as const).map((app) => (
          <button
            key={app}
            type="button"
            disabled={pending}
            onClick={() => void revoke(app)}
            className="inline-flex min-h-10 items-center gap-2 rounded-md border border-line px-3 py-2 text-xs text-mute hover:bg-raised hover:text-ink disabled:opacity-50"
          >
            <Unlink className="size-3.5" aria-hidden="true" />
            Revoke {companionNames[app]}
          </button>
        ))}
      </div>
        </>
      ) : null}
    </section>
  );
}
