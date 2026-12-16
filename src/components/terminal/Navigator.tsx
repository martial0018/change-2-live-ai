import { useState } from "react";
import { formatMoney } from "@/lib/terminal/math";
import { useTerminal } from "@/lib/terminal/store";
import type { Indicators } from "@/lib/terminal/types";

const NODES: { key: keyof Indicators; label: string }[] = [
  { key: "sma", label: "Moving Average" },
  { key: "ema", label: "Exponential MA" },
  { key: "bb", label: "Bollinger Bands" },
  { key: "rsi", label: "RSI" },
  { key: "macd", label: "MACD" },
];

export function Navigator() {
  const [open, setOpen] = useState({ account: true, indicators: true, levels: true });
  const hydrated = useTerminal((s) => s.hydrated);
  const balance = useTerminal((s) => s.balance);
  const leverage = useTerminal((s) => s.leverage);
  const indicators = useTerminal((s) => s.indicators);
  const hlines = useTerminal((s) => s.hlines);
  const symbol = useTerminal((s) => s.symbol);
  const toggleIndicator = useTerminal((s) => s.toggleIndicator);
  const removeHLine = useTerminal((s) => s.removeHLine);
  const levels = hlines.filter((line) => line.symbol === symbol);

  return (
    <section className="flex h-full min-h-0 flex-col bg-panel">
      <header className="flex h-8 shrink-0 items-center border-b border-line px-2">
        <h2 className="text-tick font-medium uppercase tracking-wide text-mute">Navigator</h2>
      </header>
      <div className="min-h-0 flex-1 overflow-auto px-2 py-2 text-data scroll-thin">
        <Group label="Accounts" open={open.account} onToggle={() => setOpen((s) => ({ ...s, account: !s.account }))}>
          <p className="py-1 pl-3 text-ink">
            Paper {hydrated ? `${formatMoney(balance)} USD` : "—"}
          </p>
          <p className="pb-1 pl-3 text-tick text-mute">Leverage 1:{leverage} · stop out 50%</p>
        </Group>
        <Group
          label="Indicators"
          open={open.indicators}
          onToggle={() => setOpen((s) => ({ ...s, indicators: !s.indicators }))}
        >
          <ul>
            {NODES.map((node) => (
              <li key={node.key}>
                <button
                  type="button"
                  className="flex h-9 w-full items-center pl-3 text-left hover:bg-raised md:h-7"
                  onClick={() => toggleIndicator(node.key)}
                >
                  <span className={indicators[node.key] ? "text-accent" : "text-ink"}>
                    {indicators[node.key] ? "●" : "○"} {node.label}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Group>
        <Group label={`Levels · ${symbol}`} open={open.levels} onToggle={() => setOpen((s) => ({ ...s, levels: !s.levels }))}>
          {levels.length === 0 ? (
            <p className="py-1 pl-3 text-tick text-mute">No horizontal lines. Choose the line tool and click the chart.</p>
          ) : (
            <ul>
              {levels.map((line) => (
                <li key={line.id} className="flex items-center justify-between pl-3">
                  <span className="font-mono text-tick">{line.price}</span>
                  <button
                    type="button"
                    className="h-9 px-2 text-tick text-mute hover:text-down md:h-7"
                    onClick={() => removeHLine(line.id)}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Group>
        <p className="mt-3 text-tick text-faint">Experts and scripts stay off on a paper desk.</p>
      </div>
    </section>
  );
}

function Group({
  label,
  open,
  onToggle,
  children,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-2">
      <button type="button" className="flex h-8 items-center gap-2 text-mute hover:text-ink" onClick={onToggle}>
        <span aria-hidden="true">{open ? "▾" : "▸"}</span>
        {label}
      </button>
      {open ? children : null}
    </div>
  );
}
