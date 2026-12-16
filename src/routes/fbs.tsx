import { createFileRoute } from "@tanstack/react-router";
import { AppAccountGate } from "@/components/auth/AppAccountGate";
import { FbsCompanion } from "@/components/fbs/FbsCompanion";

export const Route = createFileRoute("/fbs")({
  head: () => ({
    meta: [{ title: "FBS Paper Companion" }],
  }),
  component: FbsPage,
});

function FbsPage() {
  return (
    <AppAccountGate returnTo="/fbs">
      <FbsCompanion />
    </AppAccountGate>
  );
}
