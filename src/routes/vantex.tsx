import { createFileRoute } from "@tanstack/react-router";
import { AppAccountGate } from "@/components/auth/AppAccountGate";
import { VantexBot } from "@/components/vantex/VantexBot";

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
    <AppAccountGate returnTo="/vantex">
      <VantexBot />
    </AppAccountGate>
  );
}
