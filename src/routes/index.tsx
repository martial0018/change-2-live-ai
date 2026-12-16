import { createFileRoute } from "@tanstack/react-router";
import { AppAccountGate } from "@/components/auth/AppAccountGate";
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
    <AppAccountGate returnTo={phone ? "/?phone=1" : "/"}>
      <Terminal phonePreview={phone} />
    </AppAccountGate>
  );
}
