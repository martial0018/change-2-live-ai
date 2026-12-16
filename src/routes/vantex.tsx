import { createFileRoute } from "@tanstack/react-router";
import { AppAccountGate } from "@/components/auth/AppAccountGate";
import { VantexBot } from "@/components/vantex/VantexBot";

export const Route = createFileRoute("/vantex")({
  head: () => ({
    meta: [{ title: "Vantex AI Paper Bot" }],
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
