import { createFileRoute } from "@tanstack/react-router";
import { Terminal } from "@/components/terminal/Terminal";

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>) => ({
    phone: search.phone === "1" || search.phone === 1 || search.phone === true,
  }),
  component: Home,
});

function Home() {
  const { phone } = Route.useSearch();
  return <Terminal phonePreview={phone} />;
}
