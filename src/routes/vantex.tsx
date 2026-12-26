import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AppAccountGate } from "@/components/auth/AppAccountGate";
import { VantexBot } from "@/components/vantex/VantexBot";
import { getVantexAccessState } from "@/lib/terminal/vantex-access.functions";

export const Route = createFileRoute("/vantex")({
  head: () => ({
    meta: [
      { title: "VANTEX AI — Intelligent Scalper Trading Bot" },
      {
        name: "description",
        content:
          "AI-assisted market analysis and in-app strategy cycles with live-quote monitoring, optional Grok snapshots, and no broker order execution.",
      },
    ],
  }),
  component: VantexPage,
});

function VantexPage() {
  return (
    <AppAccountGate returnTo="/vantex/access">
      <VantexAccessRequired />
    </AppAccountGate>
  );
}

function VantexAccessRequired() {
  const [state, setState] = useState<"checking" | "allowed" | "error">("checking");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    getVantexAccessState()
      .then(({ granted }) => {
        if (!active) return;
        if (!granted) {
          window.location.replace("/vantex/access");
          return;
        }
        setState("allowed");
      })
      .catch((accessError: unknown) => {
        if (!active) return;
        setError(
          accessError instanceof Error ? accessError.message : "Unable to verify VANTEX access.",
        );
        setState("error");
      });
    return () => {
      active = false;
    };
  }, []);

  if (state === "allowed") return <VantexBot />;
  if (state === "error") {
    return (
      <main className="grid min-h-dvh place-items-center bg-desk px-4 py-8 text-ink">
        <section className="w-full max-w-md space-y-4 rounded-lg border border-line bg-panel p-6">
          <h1 className="text-xl font-semibold">Could not verify access</h1>
          <p className="text-sm leading-6 text-down" role="alert">
            {error}
          </p>
          <button
            className="min-h-11 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-on-accent"
            onClick={() => window.location.reload()}
            type="button"
          >
            Try again
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-desk px-4 py-8 text-ink">
      <p className="text-sm text-mute" role="status">
        Verifying access…
      </p>
    </main>
  );
}
