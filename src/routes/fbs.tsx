import { createFileRoute } from "@tanstack/react-router";
import { CompanionPairGate } from "@/components/auth/CompanionPairGate";
import { FbsCompanion } from "@/components/fbs/FbsCompanion";

export const Route = createFileRoute("/fbs")({
  head: () => ({
    meta: [{ title: "FBS Companion" }],
  }),
  component: FbsPage,
});

function FbsPage() {
  return (
    <CompanionPairGate app="fbs">
      <FbsCompanion />
    </CompanionPairGate>
  );
}
