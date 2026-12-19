import { useEffect, useState } from "react";
import { market } from "@/lib/terminal/engine";
import { formatMoney, formatPrice, formatStamp } from "@/lib/terminal/math";
import { cleanLegacyDisplayCopy } from "@/lib/terminal/display-copy";
import { getSymbol } from "@/lib/terminal/symbols";
import { useMarketRev, useTerminal } from "@/lib/terminal/store";
import { accountMetrics, floatingOf } from "@/lib/terminal/trading";
import { ORDER_KIND_LABEL, type ToolboxTab } from "@/lib/terminal/types";

const TABS: { id: ToolboxTab; label: string }[] = [
  { id: "trade", label: "Trade" },
  { id: "exposure", label: "Exposure" },
  { id: "history", label: "History" },
  { id: "journal", label: "Journal" },
  { id: "alerts", label: "Alerts" },
];

export function Toolbox() {
  const tab = useTerminal((s) => s.toolboxTab);
  const setTab = useTerminal((s) => s.setToolboxTab);
  const positions = useTerminal((s) => s.positions.length);
  const orders = useTerminal((s) => s.orders.length);

  return (
    <section className="flex h-full min-h-0 flex-col bg-panel">
      <div className="flex h-9 shrink-0 items-end gap-1 overflow-x-auto border-b border-line px-1 scroll-thin" role="tablist">
        {TABS.map((item) => {
          const count = item.id === "trade" ? positions + orders : 0;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={`h-8 shrink-0 px-3 text-data ${
                tab === item.id ? "border-b-2 border-accent text-ink" : "text-mute hover:text-ink"
              }`}
              onClick={() => setTab(item.id)}
            >
              {item.label}
              {count > 0 ? <span className="ml-1 text-tick text-accent">{count}</span> : null}
            </button>
          );
        })}
      </div>
      <div className="min-h-0 flex-1 overflow-auto scroll-thin">
        {tab === "trade" ? <TradePanel /> : null}
        {tab === "exposure" ? <ExposurePanel /> : null}
        {tab === "history" ? <HistoryPanel /> : null}
        {tab === "journal" ? <JournalPanel /> : null}
        {tab === "alerts" ? <AlertsPanel /> : null}
      </div>
    </section>
  );
}

function TradePanel() {
  const rev = useMarketRev();
  const hydrated = useTerminal((s) => s.hydrated);
  const positions = useTerminal((s) => s.positions);
  const orders = useTerminal((s) => s.orders);
  const balance = useTerminal((s) => s.balance);
  const leverage = useTerminal((s) => s.leverage);
  const closePosition = useTerminal((s) => s.closePosition);
  const cancelOrder = useTerminal((s) => s.cancelOrder);
  const openDialog = useTerminal((s) => s.openDialog);
  const closeAll = useTerminal((s) => s.closeAll);
  const [arm, setArm] = useState(false);
  void rev;

  useEffect(() => {
    if (!arm) return;
    const timer = window.setTimeout(() => setArm(false), 2500);
    return () => window.clearTimeout(timer);
  }, [arm]);

  if (!hydrated) return <p className="p-3 text-data text-mute">Restoring account…</p>;

  const metrics = accountMetrics(positions, market.quotes, balance, leverage);

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-3 py-2 text-tick">
        <Metric label="Balance" value={formatMoney(balance)} />
        <Metric label="Equity" value={formatMoney(metrics.equity)} tone={metrics.floating} />
        <Metric label="Margin" value={formatMoney(metrics.margin)} />
        <Metric label="Free" value={formatMoney(metrics.free)} />
        <Metric
          label="Level"
          value={Number.isFinite(metrics.level) ? `${metrics.level.toFixed(0)}%` : "—"}
        />
        <Metric label="Floating" value={formatMoney(metrics.floating)} tone={metrics.floating} />
        <button
          type="button"
          className="ml-auto h-9 px-2 text-data text-down hover:bg-raised disabled:text-faint"
          disabled={positions.length === 0}
          onClick={() => {
            if (!arm) {
              setArm(true);
              return;
            }
            closeAll("all");
            setArm(false);
          }}
        >
          {arm ? "Confirm close all" : "Close all"}
        </button>
      </div>
      <h3 className="px-3 pt-2 text-tick uppercase tracking-wide text-faint">Positions</h3>
      {positions.length === 0 ? (
        <p className="px-3 py-3 text-data text-mute">No open positions. Press F9 or double-click a symbol.</p>
      ) : (
        <>
          <ul className="md:hidden">
            {positions.map((pos) => {
              const spec = getSymbol(pos.symbol);
              const pl = floatingOf(pos, market.quotes);
              const now = pos.side === "buy" ? market.quotes[pos.symbol]?.bid : market.quotes[pos.symbol]?.ask;
              return (
                <li key={pos.ticket} className="border-b border-line px-3 py-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-medium">
                      {pos.symbol}{" "}
                      <span className={pos.side === "buy" ? "text-up" : "text-down"}>{pos.side}</span>{" "}
                      {pos.volume.toFixed(2)}
                    </span>
                    <span className={`font-mono ${tone(pl)}`}>{formatMoney(pl)}</span>
                  </div>
                  <p className="mt-1 font-mono text-tick text-mute">
                    Open {spec ? formatPrice(pos.openPrice, spec.digits) : pos.openPrice} · Now{" "}
                    {spec && now ? formatPrice(now, spec.digits) : "—"}
                  </p>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      className="h-11 border border-line text-data"
                      onClick={() => openDialog({ type: "modify-position", ticket: pos.ticket })}
                    >
                      Modify
                    </button>
                    <button type="button" className="h-11 bg-down text-data text-on-down" onClick={() => closePosition(pos.ticket)}>
                      Close
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-data">
              <thead className="text-tick uppercase tracking-wide text-faint">
                <tr>
                  {["Ticket", "Symbol", "Type", "Volume", "Open", "S/L", "T/P", "Price", "Profit", ""].map((head) => (
                    <th key={head} className="px-2 py-1 font-medium">
                      {head}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="font-mono">
                {positions.map((pos) => {
                  const spec = getSymbol(pos.symbol);
                  const digits = spec?.digits ?? 2;
                  const pl = floatingOf(pos, market.quotes);
                  const now = pos.side === "buy" ? market.quotes[pos.symbol]?.bid : market.quotes[pos.symbol]?.ask;
                  return (
                    <tr key={pos.ticket} className="border-t border-line">
                      <td className="px-2 py-1">{pos.ticket}</td>
                      <td className="px-2 py-1">{pos.symbol}</td>
                      <td className={`px-2 py-1 ${pos.side === "buy" ? "text-up" : "text-down"}`}>{pos.side}</td>
                      <td className="px-2 py-1">{pos.volume.toFixed(2)}</td>
                      <td className="px-2 py-1">{formatPrice(pos.openPrice, digits)}</td>
                      <td className="px-2 py-1">{pos.sl == null ? "—" : formatPrice(pos.sl, digits)}</td>
                      <td className="px-2 py-1">{pos.tp == null ? "—" : formatPrice(pos.tp, digits)}</td>
                      <td className="px-2 py-1">{now ? formatPrice(now, digits) : "—"}</td>
                      <td className={`px-2 py-1 ${tone(pl)}`}>{formatMoney(pl)}</td>
                      <td className="px-2 py-1">
                        <button type="button" className="text-mute hover:text-ink" onClick={() => openDialog({ type: "modify-position", ticket: pos.ticket })}>
                          Edit
                        </button>
                        <button type="button" className="ml-2 text-down" onClick={() => closePosition(pos.ticket)}>
                          Close
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      <h3 className="px-3 pt-3 text-tick uppercase tracking-wide text-faint">Pending orders</h3>
      {orders.length === 0 ? (
        <p className="px-3 py-3 text-data text-mute">No pending orders.</p>
      ) : (
        <ul>
          {orders.map((order) => {
            const spec = getSymbol(order.symbol);
            return (
              <li key={order.ticket} className="flex flex-wrap items-center gap-3 border-t border-line px-3 py-2 text-data">
                <span className="font-mono text-tick text-mute">#{order.ticket}</span>
                <span>{order.symbol}</span>
                <span className="text-accent">{ORDER_KIND_LABEL[order.kind]}</span>
                <span className="font-mono">{order.volume.toFixed(2)}</span>
                <span className="font-mono">{spec ? formatPrice(order.price, spec.digits) : order.price}</span>
                <button
                  type="button"
                  className="h-9 px-2 text-mute hover:text-ink"
                  onClick={() => openDialog({ type: "modify-order", ticket: order.ticket })}
                >
                  Modify
                </button>
                <button type="button" className="h-9 px-2 text-down" onClick={() => cancelOrder(order.ticket)}>
                  Cancel
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ExposurePanel() {
  const rev = useMarketRev();
  const hydrated = useTerminal((s) => s.hydrated);
  const positions = useTerminal((s) => s.positions);
  void rev;
  if (!hydrated) return <p className="p-3 text-data text-mute">Restoring account…</p>;
  const map = new Map<string, { buy: number; sell: number; profit: number }>();
  for (const pos of positions) {
    const row = map.get(pos.symbol) ?? { buy: 0, sell: 0, profit: 0 };
    if (pos.side === "buy") row.buy += pos.volume;
    else row.sell += pos.volume;
    row.profit += floatingOf(pos, market.quotes);
    map.set(pos.symbol, row);
  }
  const rows = [...map.entries()];
  if (rows.length === 0) return <p className="p-3 text-data text-mute">No exposure. Open a trade to see it here.</p>;
  const max = Math.max(...rows.map(([, row]) => row.buy + row.sell), 0.01);
  return (
    <ul>
      {rows.map(([symbol, row]) => (
        <li key={symbol} className="border-b border-line px-3 py-2">
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-medium">{symbol}</span>
            <span className={`font-mono text-data ${tone(row.profit)}`}>{formatMoney(row.profit)}</span>
          </div>
          <p className="mt-1 text-tick text-mute">
            Buy {row.buy.toFixed(2)} · Sell {row.sell.toFixed(2)} · Net {(row.buy - row.sell).toFixed(2)}
          </p>
          <div className="mt-2 h-1.5 bg-desk">
            <div className="h-full bg-accent" style={{ width: `${((row.buy + row.sell) / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function HistoryPanel() {
  const hydrated = useTerminal((s) => s.hydrated);
  const history = useTerminal((s) => s.history);
  if (!hydrated) return <p className="p-3 text-data text-mute">Restoring account…</p>;
  if (history.length === 0) return <p className="p-3 text-data text-mute">Closed trades will land here.</p>;
  const total = history.reduce((sum, deal) => sum + deal.profit, 0);
  return (
    <div>
      <p className={`px-3 py-2 text-data ${tone(total)}`}>Closed P/L {formatMoney(total)}</p>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-data">
          <thead className="text-tick uppercase tracking-wide text-faint">
            <tr>
              {["Time", "Ticket", "Symbol", "Type", "Volume", "Open", "Close", "Reason", "Profit"].map((head) => (
                <th key={head} className="px-2 py-1 font-medium">
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="font-mono">
            {history.map((deal, index) => {
              const spec = getSymbol(deal.symbol);
              const digits = spec?.digits ?? 2;
              return (
                <tr key={`${deal.ticket}-${deal.closeTime}-${index}`} className="border-t border-line">
                  <td className="px-2 py-1 whitespace-nowrap">{formatStamp(deal.closeTime)}</td>
                  <td className="px-2 py-1">{deal.ticket}</td>
                  <td className="px-2 py-1">{deal.symbol}</td>
                  <td className={`px-2 py-1 ${deal.side === "buy" ? "text-up" : "text-down"}`}>{deal.side}</td>
                  <td className="px-2 py-1">{deal.volume.toFixed(2)}</td>
                  <td className="px-2 py-1">{formatPrice(deal.openPrice, digits)}</td>
                  <td className="px-2 py-1">{formatPrice(deal.closePrice, digits)}</td>
                  <td className="px-2 py-1">{deal.reason}</td>
                  <td className={`px-2 py-1 ${tone(deal.profit)}`}>{formatMoney(deal.profit)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function JournalPanel() {
  const hydrated = useTerminal((s) => s.hydrated);
  const journal = useTerminal((s) => s.journal);
  if (!hydrated) return <p className="p-3 text-data text-mute">Restoring journal…</p>;
  if (journal.length === 0) return <p className="p-3 text-data text-mute">The journal is empty.</p>;
  return (
    <ol>
      {journal.map((entry, index) => (
        <li key={`${entry.time}-${index}`} className="grid grid-cols-[auto_1fr] gap-3 border-b border-line px-3 py-1.5 text-data">
          <time className="font-mono text-tick text-faint">{formatStamp(entry.time)}</time>
          <span className={entry.level === "error" ? "text-down" : entry.level === "trade" ? "text-ink" : "text-mute"}>
            {cleanLegacyDisplayCopy(entry.text)}
          </span>
        </li>
      ))}
    </ol>
  );
}

function AlertsPanel() {
  const hydrated = useTerminal((s) => s.hydrated);
  const alerts = useTerminal((s) => s.alerts);
  const symbol = useTerminal((s) => s.symbol);
  const removeAlert = useTerminal((s) => s.removeAlert);
  const openDialog = useTerminal((s) => s.openDialog);
  if (!hydrated) return <p className="p-3 text-data text-mute">Restoring alerts…</p>;
  return (
    <div>
      <div className="flex items-center justify-between px-3 py-2">
        <p className="text-data text-mute">Price alerts fire once, then stay in the list.</p>
        <button type="button" className="h-9 px-2 text-data text-accent" onClick={() => openDialog({ type: "alert", symbol, price: 0 })}>
          New alert
        </button>
      </div>
      {alerts.length === 0 ? (
        <p className="px-3 py-2 text-data text-mute">No alerts yet.</p>
      ) : (
        <ul>
          {alerts.map((alert) => {
            const spec = getSymbol(alert.symbol);
            return (
              <li key={alert.id} className="flex items-center justify-between gap-3 border-t border-line px-3 py-2 text-data">
                <span>
                  {alert.symbol} {alert.direction}{" "}
                  <span className="font-mono">{spec ? formatPrice(alert.price, spec.digits) : alert.price}</span>
                  {alert.fired ? <span className="ml-2 text-tick text-accent">fired</span> : null}
                </span>
                <button type="button" className="h-9 px-2 text-mute hover:text-down" onClick={() => removeAlert(alert.id)}>
                  Delete
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Metric({ label, value, tone: pnl }: { label: string; value: string; tone?: number }) {
  return (
    <span className="text-mute">
      {label} <span className={`font-mono text-data ${pnl == null ? "text-ink" : tone(pnl)}`}>{value}</span>
    </span>
  );
}

function tone(value: number): string {
  if (value > 0.004) return "text-up";
  if (value < -0.004) return "text-down";
  return "text-mute";
}
