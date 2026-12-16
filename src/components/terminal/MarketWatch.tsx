import { useEffect, useRef, useState } from "react";
import { hasUsableQuote, market } from "@/lib/terminal/engine";
import { formatChange, formatPrice } from "@/lib/terminal/math";
import { CATEGORIES, getSymbol, pointOf, SYMBOLS, type Category } from "@/lib/terminal/symbols";
import { useMarketRev, useTerminal } from "@/lib/terminal/store";

export function MarketWatch() {
  const rev = useMarketRev();
  const symbol = useTerminal((s) => s.symbol);
  const oneClick = useTerminal((s) => s.oneClick);
  const hydrated = useTerminal((s) => s.hydrated);
  const volumeBySymbol = useTerminal((s) => s.volumeBySymbol);
  const selectSymbol = useTerminal((s) => s.selectSymbol);
  const openDialog = useTerminal((s) => s.openDialog);
  const placeMarket = useTerminal((s) => s.placeMarket);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category | "all">("all");
  void rev;

  const needle = query.trim().toLowerCase();
  const rows = SYMBOLS.filter((spec) => {
    if (category !== "all" && spec.category !== category) return false;
    if (!needle) return true;
    return (
      spec.id.toLowerCase().includes(needle) || spec.description.toLowerCase().includes(needle)
    );
  });

  return (
    <section className="flex h-full min-h-0 flex-col bg-panel">
      <header className="flex h-8 shrink-0 items-center justify-between border-b border-line px-2">
        <h2 className="text-tick font-medium uppercase tracking-wide text-mute">Market Watch</h2>
        <span className="text-tick text-faint">{rows.length}</span>
      </header>
      <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-line px-1 py-1 scroll-thin">
        {CATEGORIES.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`h-7 shrink-0 px-2 text-tick ${
              category === item.id ? "bg-raised text-ink" : "text-mute hover:text-ink"
            }`}
            onClick={() => setCategory(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <label className="sr-only" htmlFor="symbol-search">
        Filter symbols
      </label>
      <input
        id="symbol-search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Find symbol"
        className="h-9 shrink-0 border-b border-line px-2 text-data outline-none placeholder:text-faint focus:bg-raised"
      />
      <div className="grid h-7 shrink-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 border-b border-line px-2 text-tick uppercase tracking-wide text-faint">
        <span>Symbol</span>
        <span className="w-20 text-right">Bid / Last</span>
        <span className="w-20 text-right">Ask</span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto scroll-thin">
        {rows.length === 0 ? (
          <p className="px-3 py-6 text-data text-mute">No symbols match that filter.</p>
        ) : (
          rows.map((spec) => {
            const quote = market.quotes[spec.id];
            const live = hasUsableQuote(spec.id);
            const mid = live && quote ? (quote.bid + quote.ask) / 2 : spec.basePrice;
            const open = market.sessionOpen[spec.id] ?? spec.basePrice;
            const change = live ? ((mid - open) / open) * 100 : 0;
            const spread =
              live && quote
                ? Math.round((quote.ask - quote.bid) / pointOf(spec.digits))
                : spec.spreadPoints;
            return (
              <div
                key={spec.id}
                role="button"
                tabIndex={0}
                onClick={() => selectSymbol(spec.id)}
                onDoubleClick={() => openDialog({ type: "order", symbol: spec.id })}
                onKeyDown={(event) => {
                  if (event.key === "Enter") selectSymbol(spec.id);
                }}
                className={`border-b border-line px-2 py-1 ${symbol === spec.id ? "bg-raised" : "hover:bg-desk"}`}
              >
                <div className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 md:min-h-7">
                  <div className="min-w-0">
                    <div className="truncate text-data font-medium">
                      {spec.id}
                      {!live && market.feedStatus.source !== "simulated"
                        ? " · N/A"
                        : ""}
                    </div>
                    <div
                      className={`truncate text-tick ${live ? (change >= 0 ? "text-up" : "text-down") : "text-mute"}`}
                    >
                      {live
                        ? `${formatChange(change)} · ${spread}`
                        : "No live quote"}
                    </div>
                  </div>
                  {live && quote ? (
                    <>
                      <FlashPrice value={quote.bid} digits={spec.digits} />
                      <FlashPrice value={quote.ask} digits={spec.digits} />
                    </>
                  ) : (
                    <span className="col-span-2 w-20 text-right font-mono text-data text-faint">
                      —
                    </span>
                  )}
                </div>
                {oneClick ? (
                  <div className="mt-1 grid grid-cols-2 gap-1 pb-1">
                    <button
                      type="button"
                      disabled={!hydrated || !live}
                      className="h-11 bg-down text-data font-medium text-on-down disabled:opacity-40"
                      onClick={(event) => {
                        event.stopPropagation();
                        const volume = volumeBySymbol[spec.id] ?? spec.defaultVolume;
                        placeMarket({
                          symbol: spec.id,
                          side: "sell",
                          volume,
                          sl: null,
                          tp: null,
                          comment: "",
                        });
                      }}
                    >
                      Sell
                    </button>
                    <button
                      type="button"
                      disabled={!hydrated || !live}
                      className="h-11 bg-up text-data font-medium text-on-up disabled:opacity-40"
                      onClick={(event) => {
                        event.stopPropagation();
                        const volume = volumeBySymbol[spec.id] ?? spec.defaultVolume;
                        placeMarket({
                          symbol: spec.id,
                          side: "buy",
                          volume,
                          sl: null,
                          tp: null,
                          comment: "",
                        });
                      }}
                    >
                      Buy
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}

function FlashPrice({ value, digits }: { value: number; digits: number }) {
  const prev = useRef(value);
  const [flash, setFlash] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (value > prev.current) setFlash("up");
    else if (value < prev.current) setFlash("down");
    prev.current = value;
    const timer = window.setTimeout(() => setFlash(null), 320);
    return () => window.clearTimeout(timer);
  }, [value]);
  return (
    <span
      className={`w-20 text-right font-mono text-data tabular-nums ${
        flash === "up" ? "flash-up" : flash === "down" ? "flash-down" : ""
      }`}
    >
      {formatPrice(value, digits)}
    </span>
  );
}

export function symbolOrFallback(id: string) {
  return getSymbol(id) ?? SYMBOLS[0];
}
