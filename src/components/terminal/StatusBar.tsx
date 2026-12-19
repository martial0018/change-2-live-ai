import { useEffect, useState } from "react";
import { market } from "@/lib/terminal/engine";
import { formatMoney, formatUtc } from "@/lib/terminal/math";
import { useMarketRev, useTerminal } from "@/lib/terminal/store";
import { accountMetrics } from "@/lib/terminal/trading";

export function StatusBar() {
  const rev = useMarketRev();
  const hydrated = useTerminal((s) => s.hydrated);
  const balance = useTerminal((s) => s.balance);
  const positions = useTerminal((s) => s.positions);
  const leverage = useTerminal((s) => s.leverage);
  const [now, setNow] = useState<number | null>(null);
  void rev;

  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  const metrics = hydrated ? accountMetrics(positions, market.quotes, balance, leverage) : null;
  const feed = market.feedStatus;
  const feedLabel =
    feed.source === "Biquote"
      ? feed.connected
        ? "Biquote live bid/ask"
        : "Biquote disconnected"
      : feed.source === "FBS MT5"
        ? feed.connected
          ? "FBS MT5"
          : "FBS MT5 disconnected"
        : feed.error
          ? "Indicative prices · live data offline"
          : "Indicative prices";

  return (
    <footer className="hidden shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-line bg-panel px-2 py-1 text-tick md:flex">
      <span className="flex items-center gap-1.5 text-mute" title={feed.error ?? undefined}>
        <span
          className={`size-1.5 rounded-full ${
            feed.connected ? "bg-up" : feed.source === "simulated" ? "bg-[#d58e28]" : "bg-down"
          }`}
        />
        {feedLabel}
      </span>
      <Field
        label="Balance"
        value={metrics ? formatMoney(metrics.equity - metrics.floating) : "—"}
      />
      <Field
        label="Equity"
        value={metrics ? formatMoney(metrics.equity) : "—"}
        className={pnlClass(metrics?.floating)}
      />
      <Field label="Margin" value={metrics ? formatMoney(metrics.margin) : "—"} />
      <Field label="Free" value={metrics ? formatMoney(metrics.free) : "—"} />
      <Field
        label="Level"
        value={metrics && Number.isFinite(metrics.level) ? `${metrics.level.toFixed(0)}%` : "—"}
      />
      <span className="ml-auto font-mono text-mute">
        {now == null ? "--:--:--" : `${formatUtc(now)} UTC`}
      </span>
    </footer>
  );
}

function Field({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <span className="text-faint">
      {label} <span className={`font-mono ${className ?? "text-ink"}`}>{value}</span>
    </span>
  );
}

function pnlClass(value: number | undefined): string {
  if (value == null) return "";
  if (value > 0.004) return "text-up";
  if (value < -0.004) return "text-down";
  return "";
}
