import { useState } from "react";
import { ChevronRight, ListFilter, X } from "lucide-react";
import { market } from "@/lib/terminal/engine";
import { formatMoney, formatPrice, formatStamp } from "@/lib/terminal/math";
import { getSymbol } from "@/lib/terminal/symbols";
import { useMarketRev, useTerminal } from "@/lib/terminal/store";
import { floatingOf } from "@/lib/terminal/trading";

type PositionSection = "open" | "orders" | "history";
type PositionFilter = "all" | "profit" | "loss";

export function PositionsPage({
  onGoToTrade,
  onOpenChart,
}: {
  onGoToTrade: () => void;
  onOpenChart: () => void;
}) {
  const rev = useMarketRev();
  const hydrated = useTerminal((state) => state.hydrated);
  const positions = useTerminal((state) => state.positions);
  const orders = useTerminal((state) => state.orders);
  const history = useTerminal((state) => state.history);
  const closePosition = useTerminal((state) => state.closePosition);
  const closeAll = useTerminal((state) => state.closeAll);
  const cancelOrder = useTerminal((state) => state.cancelOrder);
  const openDialog = useTerminal((state) => state.openDialog);
  const [section, setSection] = useState<PositionSection>("open");
  const [filter, setFilter] = useState<PositionFilter>("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const [focusedTicket, setFocusedTicket] = useState<number | null>(null);
  void rev;

  const sortedPositions = [...positions].sort((a, b) => b.openTime - a.openTime);
  const totalFloating = positions.reduce((total, position) => total + floatingOf(position, market.quotes), 0);
  const filteredPositions =
    filter === "all"
      ? sortedPositions
      : sortedPositions.filter((position) => {
          const profit = floatingOf(position, market.quotes);
          return filter === "profit" ? profit > 0 : profit < 0;
        });

  const focusedPosition =
    focusedTicket == null
      ? null
      : (positions.find((position) => position.ticket === focusedTicket) ?? null);
  const emptyState =
    section === "open"
      ? {
          title:
            positions.length > 0 ? "No positions match this filter" : "You have no open positions",
          text: "Open new positions in the Trade tab or in the instrument chart.",
          action: positions.length > 0 ? "Show all positions" : "Go to Trade tab",
        }
      : section === "orders"
        ? {
            title: "You have no pending orders",
            text: "Pending orders you place will appear here.",
            action: "Go to Trade tab",
          }
        : {
            title: "No trade history yet",
            text: "Closed positions will appear here.",
            action: "Go to Trade tab",
          };

  return (
    <section className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-14 items-center justify-between px-4">
        <h1 className="text-2xl font-normal">Positions</h1>
        <div className="relative">
          <button
            type="button"
            aria-label="Position filters and bulk actions"
            aria-expanded={filterOpen}
            className="flex size-10 items-center justify-center rounded-full text-up hover:bg-raised"
            onClick={() => setFilterOpen((open) => !open)}
          >
            <ListFilter className="size-5" />
          </button>
          {filterOpen ? (
            <div className="absolute right-0 top-full z-20 w-56 rounded-xl border border-line bg-panel p-2 shadow-xl">
              <p className="px-3 py-2 text-xs font-medium uppercase tracking-wide text-mute">
                Open positions
              </p>
              {(
                [
                  ["all", "All positions"],
                  ["profit", "Profitable"],
                  ["loss", "Losing"],
                ] as const
              ).map(([value, label]) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={filter === value}
                  className={`h-10 w-full rounded-lg px-3 text-left text-sm ${
                    filter === value ? "bg-raised font-medium text-up" : "text-ink hover:bg-raised"
                  }`}
                  onClick={() => {
                    setFilter(value);
                    setSection("open");
                    setFilterOpen(false);
                  }}
                >
                  {label}
                </button>
              ))}
              <div className="mt-2 border-t border-line pt-2">
                <p className="px-3 py-2 text-xs font-medium uppercase tracking-wide text-mute">
                  Close positions
                </p>
                {(
                  [
                    ["all", "Close all"],
                    ["profit", "Close profitable"],
                    ["loss", "Close losing"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    type="button"
                    key={value}
                    className="h-10 w-full rounded-lg px-3 text-left text-sm text-down hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={positions.length === 0}
                    onClick={() => {
                      closeAll(value);
                      setFilterOpen(false);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 gap-5 border-b border-line px-4" role="tablist">
        {(
          [
            ["open", "Open"],
            ["orders", "Orders"],
            ["history", "History"],
          ] as const
        ).map(([value, label]) => (
          <button
            type="button"
            role="tab"
            aria-selected={section === value}
            key={value}
            className={`flex min-h-9 items-center gap-1.5 border-b-2 px-0.5 text-base ${
              section === value ? "border-up font-medium text-up" : "border-transparent text-ink"
            }`}
            onClick={() => {
              setSection(value);
              setFilterOpen(false);
            }}
          >
            {label}
            {value === "open" && positions.length > 0 ? (
              <span className="flex size-5 items-center justify-center rounded-full bg-raised text-xs font-normal text-ink">
                {positions.length}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {hydrated && section === "open" ? (
        <div className="mx-4 mb-4 mt-3 flex min-h-11 shrink-0 items-center justify-between rounded-xl bg-raised px-4">
        <p className="text-sm">
          P&amp;L:{" "}
          <span className={totalFloating < 0 ? "text-down" : "text-up"}>
            {formatCurrency(totalFloating)}
          </span>
        </p>
        <button
          type="button"
          className="min-h-10 px-2 text-sm text-link disabled:opacity-50"
          disabled={positions.length === 0}
          onClick={() => closeAll("all")}
        >
          Close all
        </button>
        </div>
      ) : null}

      {hydrated && section === "open" && filteredPositions.length > 0 ? (
        <ul className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto scroll-thin">
          {filteredPositions.map((position) => {
            const spec = getSymbol(position.symbol);
            const quote = market.quotes[position.symbol];
            const current = quote == null ? null : position.side === "buy" ? quote.bid : quote.ask;
            const profit = floatingOf(position, market.quotes);
            return (
              <li key={position.ticket} className="border-b border-line">
              <div className="grid min-h-15 grid-cols-[32px_minmax(76px,0.9fr)_minmax(0,1.5fr)_16px] items-center gap-2 px-1 py-1">
                <button
                  type="button"
                  aria-label={`Close ${position.symbol} ${position.side} position`}
                  className="flex size-11 items-center justify-center text-faint hover:text-down"
                  onClick={() => closePosition(position.ticket)}
                >
                  <X className="size-5" />
                </button>
                <button
                  type="button"
                  aria-label={`Open ${position.symbol} ${position.side} position actions`}
                  className="min-w-0 text-left"
                  onClick={() => setFocusedTicket(position.ticket)}
                >
                  <span className="block truncate text-sm leading-5">{position.symbol}</span>
                  <span
                    className={`mt-1 block truncate text-sm font-medium leading-5 tabular-nums ${profit < 0 ? "text-down" : "text-up"}`}
                  >
                    {formatCurrency(profit)}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`View ${position.symbol} ${position.side} position details`}
                  className="min-w-0 text-left"
                  onClick={() => setFocusedTicket(position.ticket)}
                >
                  <span className="block truncate text-sm leading-5">
                    {position.side === "buy" ? "Buy" : "Sell"} {position.volume.toFixed(2)} lot
                  </span>
                  <span className="mt-1 block whitespace-nowrap text-sm leading-5 tabular-nums">
                    {spec
                      ? formatPositionPrice(position.openPrice, spec.digits)
                      : position.openPrice}{" "}
                    → {spec && current != null ? formatPositionPrice(current, spec.digits) : "—"}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Open ${position.symbol} position actions`}
                  className="flex size-8 items-center justify-center text-mute"
                  onClick={() => setFocusedTicket(position.ticket)}
                >
                  <ChevronRight className="size-5" />
                </button>
              </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {section === "open" ? (
        <div className="flex shrink-0 justify-center px-4 pb-8 pt-4">
        <button
          type="button"
          className="min-h-10 rounded-full border border-line bg-panel px-6 text-sm shadow-lg"
          onClick={onOpenChart}
        >
          Open chart
        </button>
        </div>
      ) : null}

      {hydrated && section === "orders" && orders.length > 0 ? (
        <ul className="min-h-0 flex-1 overflow-y-auto scroll-thin">
          {orders.map((order) => {
            const spec = getSymbol(order.symbol);
            return (
              <li key={order.ticket} className="border-b border-line px-4 py-3">
                <button
                  type="button"
                  className="w-full text-left"
                  onClick={() => openDialog({ type: "modify-order", ticket: order.ticket })}
                >
                  <span className="block text-base font-medium">
                    {order.symbol} · {order.kind.replaceAll("_", " ")} · {order.volume.toFixed(2)}
                  </span>
                  <span className="mt-1 block text-sm text-mute">
                    {spec ? formatPrice(order.price, spec.digits) : order.price}
                  </span>
                </button>
                <button
                  type="button"
                  className="mt-2 min-h-10 text-sm text-down"
                  onClick={() => cancelOrder(order.ticket)}
                >
                  Cancel order
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {hydrated && section === "history" && history.length > 0 ? (
        <ul className="min-h-0 flex-1 overflow-y-auto scroll-thin">
          {[...history]
            .sort((a, b) => b.closeTime - a.closeTime)
            .map((deal) => (
              <li
                key={`${deal.ticket}-${deal.closeTime}`}
                className="flex min-h-20 items-center justify-between gap-3 border-b border-line px-4 py-3"
              >
                <span className="min-w-0">
                  <span className="block text-base font-medium">
                    {deal.symbol}{" "}
                    <span className={deal.side === "buy" ? "text-up" : "text-down"}>
                      {deal.side}
                    </span>{" "}
                    {deal.volume.toFixed(2)}
                  </span>
                  <span className="mt-1 block truncate text-sm text-mute">
                    {formatStamp(deal.closeTime)}
                  </span>
                </span>
                <span
                  className={`shrink-0 text-lg font-medium tabular-nums ${deal.profit < 0 ? "text-down" : "text-up"}`}
                >
                  {formatCurrency(deal.profit)}
                </span>
              </li>
            ))}
        </ul>
      ) : null}

      {(!hydrated ||
        (section === "open" && filteredPositions.length === 0) ||
        (section === "orders" && orders.length === 0) ||
        (section === "history" && history.length === 0)) && (
        <section className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          {!hydrated ? (
            <h2 className="text-xl font-normal text-mute">Restoring account…</h2>
          ) : (
            <>
              <h2 className="text-xl font-normal text-mute">{emptyState.title}</h2>
              <p className="max-w-sm text-base leading-relaxed text-mute">{emptyState.text}</p>
              <button
                type="button"
                className="mt-2 min-h-11 px-4 text-lg text-link"
                onClick={() => {
                  if (section === "open" && positions.length > 0) {
                    setFilter("all");
                    return;
                  }
                  onGoToTrade();
                }}
              >
                {emptyState.action}
              </button>
            </>
          )}
        </section>
      )}

      {focusedPosition ? (
        <div className="absolute inset-0 z-30 flex items-end">
          <button
            type="button"
            aria-label="Close position actions"
            className="absolute inset-0 bg-ink/30"
            onClick={() => setFocusedTicket(null)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="position-actions-title"
            className="relative w-full border-t border-line bg-panel pb-safe"
          >
            <p
              id="position-actions-title"
              className="border-b border-line px-4 py-3 text-base font-medium"
            >
              {focusedPosition.symbol}, {focusedPosition.side} {focusedPosition.volume.toFixed(2)}
            </p>
            <button
              type="button"
              className="h-12 w-full px-4 text-left"
              onClick={() => {
                openDialog({ type: "modify-position", ticket: focusedPosition.ticket });
                setFocusedTicket(null);
              }}
            >
              Modify
            </button>
            <button
              type="button"
              className="h-12 w-full border-t border-line px-4 text-left text-down"
              onClick={() => {
                closePosition(focusedPosition.ticket);
                setFocusedTicket(null);
              }}
            >
              Close
            </button>
            <button
              type="button"
              className="h-12 w-full border-t border-line px-4 text-left text-mute"
              onClick={() => setFocusedTicket(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function formatCurrency(value: number): string {
  const sign = value < 0 ? "-$" : value > 0 ? "+$" : "$";
  return `${sign}${formatMoney(Math.abs(value))}`;
}

function formatPositionPrice(value: number, digits: number): string {
  const formatted = formatPrice(value, digits);
  if (formatted === "—") return formatted;
  const [whole, fraction] = formatted.split(".");
  const groupedWhole = Number(whole).toLocaleString("en-US");
  return fraction == null ? groupedWhole : `${groupedWhole}.${fraction}`;
}
