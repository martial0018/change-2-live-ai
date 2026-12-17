import { createFileRoute } from "@tanstack/react-router";
import { CompanionPairGate } from "@/components/auth/CompanionPairGate";
import { Terminal } from "@/components/terminal/Terminal";

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>) => ({
    phone: search.phone === "1" || search.phone === 1 || search.phone === true,
  }),
  component: Home,
});

function Home() {
  const { phone } = Route.useSearch();
  return (
    <CompanionPairGate app="meridian">
      <Terminal phonePreview={phone} />
    </CompanionPairGate>
  );
}
