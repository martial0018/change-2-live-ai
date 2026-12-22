import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { hasUsableQuote, market } from "@/lib/terminal/engine";
import { formatMoney, formatPrice, normalizeVolume } from "@/lib/terminal/math";
import { MAX_LEVERAGE } from "@/lib/terminal/shared-account";
import { getSymbol, pointOf, SYMBOLS } from "@/lib/terminal/symbols";
import { useMarketRev, useTerminal } from "@/lib/terminal/store";
import { accountMetrics, marginFor } from "@/lib/terminal/trading";
import {
  ORDER_KIND_LABEL,
  TIMEFRAMES,
  type OrderKind,
  type PendingKind,
  type Side,
} from "@/lib/terminal/types";

const fieldClass =
  "h-11 w-full border border-line bg-desk px-2 font-mono text-data outline-none focus:border-accent";

export function Dialogs() {
  const dialog = useTerminal((s) => s.dialog);
  if (dialog.type === "none") return null;
  if (dialog.type === "order") return <OrderDialog symbol={dialog.symbol} />;
  if (dialog.type === "modify-position") return <ModifyPosition ticket={dialog.ticket} />;
  if (dialog.type === "modify-order") return <ModifyOrder ticket={dialog.ticket} />;
  if (dialog.type === "options") return <OptionsDialog />;
  if (dialog.type === "about") return <AboutDialog />;
  if (dialog.type === "alert") return <AlertDialog symbol={dialog.symbol} />;
  if (dialog.type === "reset") return <ResetDialog />;
  return <MobileMenu />;
}

function Modal({ title, children }: { title: string; children: React.ReactNode }) {
  const close = useTerminal((s) => s.closeDialog);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  return (
    <div
      className="overlay fixed inset-0 z-40 flex items-end justify-center sm:items-center sm:p-3"
      onMouseDown={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="dialog-card flex w-full max-w-lg flex-col overflow-hidden border border-line bg-panel shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="flex h-11 shrink-0 items-center justify-between border-b border-line bg-raised px-3">
          <h2 className="text-ui font-medium">{title}</h2>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={close}
            className="flex size-11 items-center justify-center text-mute hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </header>
        <div className="min-h-0 overflow-auto p-3">{children}</div>
      </div>
    </div>
  );
}

function OrderDialog({ symbol: initialSymbol }: { symbol: string }) {
  const rev = useMarketRev();
  const hydrated = useTerminal((s) => s.hydrated);
  const leverage = useTerminal((s) => s.leverage);
  const positions = useTerminal((s) => s.positions);
  const balance = useTerminal((s) => s.balance);
  const volumeBySymbol = useTerminal((s) => s.volumeBySymbol);
  const placeMarket = useTerminal((s) => s.placeMarket);
  const placePending = useTerminal((s) => s.placePending);
  const closeDialog = useTerminal((s) => s.closeDialog);
  const selectSymbol = useTerminal((s) => s.selectSymbol);
  const [symbol, setSymbol] = useState(initialSymbol);
  const spec = getSymbol(symbol);
  const remembered = volumeBySymbol[symbol] ?? spec?.defaultVolume ?? 0.1;
  const [volume, setVolume] = useState(remembered.toFixed(2));
  const [kind, setKind] = useState<OrderKind>("market");
  const [price, setPrice] = useState("");
  const [sl, setSl] = useState("");
  const [tp, setTp] = useState("");
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  void rev;

  useEffect(() => {
    const next = volumeBySymbol[symbol] ?? getSymbol(symbol)?.defaultVolume ?? 0.1;
    setVolume(next.toFixed(2));
    setSl("");
    setTp("");
    setError(null);
  }, [symbol, volumeBySymbol]);

  useEffect(() => {
    if (kind === "market") return;
    const current = getSymbol(symbol);
    const quote = market.quotes[symbol];
    if (!current || !quote) return;
    const pad = pointOf(current.digits) * 40;
    const seeded = kind === "buy_limit" || kind === "sell_stop" ? quote.bid - pad : quote.ask + pad;
    setPrice(seeded.toFixed(current.digits));
  }, [kind, symbol]);

  if (!spec) return null;
  const quote = market.quotes[symbol];
  const live = hasUsableQuote(symbol);
  const metrics = accountMetrics(positions, market.quotes, balance, leverage);
  const vol = normalizeVolume(Number(volume));
  const refPrice =
    kind === "market" ? (quote?.ask ?? spec.basePrice) : Number(price) || spec.basePrice;
  const margin = vol ? marginFor(spec, vol, refPrice, leverage, market.quotes) : 0;

  const submit = (side: Side) => {
    setError(null);
    if (!live) {
      setError("No current quote is available for this symbol.");
      return;
    }
    const parsedVol = normalizeVolume(Number(volume));
    if (parsedVol == null) {
      setError("Volume must be between 0.01 and 100.00.");
      return;
    }
    const parsedSl = readOpt(sl);
    const parsedTp = readOpt(tp);
    if (parsedSl === "bad" || parsedTp === "bad") {
      setError("Stop loss and take profit must be prices, or left blank.");
      return;
    }
    if (kind === "market") {
      const result = placeMarket({
        symbol,
        side,
        volume: parsedVol,
        sl: parsedSl,
        tp: parsedTp,
        comment,
      });
      if (!result.ok) setError(result.error);
      else closeDialog();
      return;
    }
    const pendingKind = kindFor(kind, side);
    if (!pendingKind) {
      setError("Pick a pending order type, or use the buy and sell buttons for a market fill.");
      return;
    }
    const parsedPrice = readOpt(price);
    if (parsedPrice == null || parsedPrice === "bad") {
      setError("Enter a pending price.");
      return;
    }
    const result = placePending({
      symbol,
      kind: pendingKind,
      volume: parsedVol,
      price: parsedPrice,
      sl: parsedSl,
      tp: parsedTp,
      comment,
    });
    if (!result.ok) setError(result.error);
    else closeDialog();
  };

  return (
    <Modal title="New order">
      <div className="grid gap-3">
        <label className="grid gap-1 text-tick text-mute">
          Symbol
          <select
            className={fieldClass}
            value={symbol}
            onChange={(event) => {
              setSymbol(event.target.value);
              selectSymbol(event.target.value);
            }}
          >
            {SYMBOLS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.id} — {item.description}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-tick text-mute">
          Type
          <select
            className={fieldClass}
            value={kind}
            onChange={(event) => setKind(event.target.value as OrderKind)}
          >
            {(Object.keys(ORDER_KIND_LABEL) as OrderKind[]).map((item) => (
              <option key={item} value={item}>
                {ORDER_KIND_LABEL[item]}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-tick text-mute">
          Volume
          <input
            className={fieldClass}
            inputMode="decimal"
            value={volume}
            onChange={(event) => setVolume(event.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-1">
          {[0.01, 0.1, 0.5, 1, 2].map((chip) => (
            <button
              key={chip}
              type="button"
              className="h-9 border border-line px-3 text-tick text-mute hover:text-ink"
              onClick={() => setVolume(chip.toFixed(2))}
            >
              {chip.toFixed(2)}
            </button>
          ))}
        </div>
        {kind !== "market" ? (
          <label className="grid gap-1 text-tick text-mute">
            Price
            <input
              className={fieldClass}
              inputMode="decimal"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
            />
          </label>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <label className="grid gap-1 text-tick text-mute">
            Stop loss
            <input
              className={fieldClass}
              inputMode="decimal"
              value={sl}
              placeholder="optional"
              onChange={(event) => setSl(event.target.value)}
            />
          </label>
          <label className="grid gap-1 text-tick text-mute">
            Take profit
            <input
              className={fieldClass}
              inputMode="decimal"
              value={tp}
              placeholder="optional"
              onChange={(event) => setTp(event.target.value)}
            />
          </label>
        </div>
        <label className="grid gap-1 text-tick text-mute">
          Comment
          <input
            className={fieldClass}
            value={comment}
            maxLength={31}
            onChange={(event) => setComment(event.target.value)}
          />
        </label>
        <p className="text-tick text-mute">
          Margin about {formatMoney(margin)} · Free {hydrated ? formatMoney(metrics.free) : "—"} ·
          1:{leverage}
        </p>
        {error ? <p className="text-data text-down">{error}</p> : null}
        {kind === "market" ? (
          <div className="grid grid-cols-[1fr_auto_1fr] items-stretch gap-2">
            <button
              type="button"
              disabled={!hydrated || !live}
              className="bg-down px-2 py-3 text-on-down disabled:opacity-40"
              onClick={() => submit("sell")}
            >
              <span className="block text-tick uppercase tracking-wide">Sell</span>
              <span className="font-mono text-xl">
                {live && quote ? formatPrice(quote.bid, spec.digits) : "—"}
              </span>
            </button>
            <div className="flex items-center text-tick text-mute">{spec.spreadPoints}</div>
            <button
              type="button"
              disabled={!hydrated || !live}
              className="bg-accent px-2 py-3 text-on-accent disabled:opacity-40"
              onClick={() => submit("buy")}
            >
              <span className="block text-tick uppercase tracking-wide">Buy</span>
              <span className="font-mono text-xl">
                {live && quote ? formatPrice(quote.ask, spec.digits) : "—"}
              </span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={!hydrated || !live}
            className="h-12 bg-accent text-ui font-medium text-on-accent disabled:opacity-40"
            onClick={() => submit(kind.startsWith("buy") ? "buy" : "sell")}
          >
            Place {ORDER_KIND_LABEL[kind].toLowerCase()}
          </button>
        )}
        <p className="text-tick text-faint">
          Orders are not sent to a broker. Sell hits the bid; buy hits the ask. Quotes may be live or
          indicative.
        </p>
      </div>
    </Modal>
  );
}

function kindFor(kind: OrderKind, side: Side): PendingKind | null {
  if (kind === "market") return null;
  if (kind.startsWith("buy") && side !== "buy") return null;
  if (kind.startsWith("sell") && side !== "sell") return null;
  return kind;
}

function ModifyPosition({ ticket }: { ticket: number }) {
  const pos = useTerminal((s) => s.positions.find((item) => item.ticket === ticket));
  const closePosition = useTerminal((s) => s.closePosition);
  const modifyPosition = useTerminal((s) => s.modifyPosition);
  const spec = pos ? getSymbol(pos.symbol) : undefined;
  const [sl, setSl] = useState(
    pos && spec && pos.sl != null ? formatPrice(pos.sl, spec.digits) : "",
  );
  const [tp, setTp] = useState(
    pos && spec && pos.tp != null ? formatPrice(pos.tp, spec.digits) : "",
  );
  const [volume, setVolume] = useState(pos ? pos.volume.toFixed(2) : "");
  const [error, setError] = useState<string | null>(null);
  if (!pos || !spec) {
    return (
      <Modal title="Position">
        <p className="text-data text-mute">That position is already closed.</p>
      </Modal>
    );
  }
  return (
    <Modal title={`#${pos.ticket} ${pos.symbol}`}>
      <div className="grid gap-3">
        <p className="text-data">
          <span className={pos.side === "buy" ? "text-up" : "text-down"}>{pos.side}</span>{" "}
          {pos.volume.toFixed(2)} at{" "}
          <span className="font-mono">{formatPrice(pos.openPrice, spec.digits)}</span>
        </p>
        <label className="grid gap-1 text-tick text-mute">
          Stop loss
          <input
            className={fieldClass}
            value={sl}
            onChange={(event) => setSl(event.target.value)}
          />
        </label>
        <label className="grid gap-1 text-tick text-mute">
          Take profit
          <input
            className={fieldClass}
            value={tp}
            onChange={(event) => setTp(event.target.value)}
          />
        </label>
        {error ? <p className="text-data text-down">{error}</p> : null}
        <button
          type="button"
          className="h-11 bg-accent text-on-accent"
          onClick={() => {
            const parsedSl = readOpt(sl);
            const parsedTp = readOpt(tp);
            if (parsedSl === "bad" || parsedTp === "bad") {
              setError("Stops must be prices, or blank.");
              return;
            }
            const result = modifyPosition(ticket, parsedSl, parsedTp);
            if (!result.ok) setError(result.error);
          }}
        >
          Update stops
        </button>
        <label className="grid gap-1 text-tick text-mute">
          Close volume
          <input
            className={fieldClass}
            value={volume}
            onChange={(event) => setVolume(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="h-11 bg-down text-on-down"
          onClick={() => {
            const result = closePosition(ticket, Number(volume));
            if (!result.ok) setError(result.error);
          }}
        >
          Close
        </button>
      </div>
    </Modal>
  );
}

function ModifyOrder({ ticket }: { ticket: number }) {
  const order = useTerminal((s) => s.orders.find((item) => item.ticket === ticket));
  const modifyOrder = useTerminal((s) => s.modifyOrder);
  const cancelOrder = useTerminal((s) => s.cancelOrder);
  const spec = order ? getSymbol(order.symbol) : undefined;
  const [price, setPrice] = useState(order && spec ? formatPrice(order.price, spec.digits) : "");
  const [sl, setSl] = useState(
    order && spec && order.sl != null ? formatPrice(order.sl, spec.digits) : "",
  );
  const [tp, setTp] = useState(
    order && spec && order.tp != null ? formatPrice(order.tp, spec.digits) : "",
  );
  const [volume, setVolume] = useState(order ? order.volume.toFixed(2) : "");
  const [error, setError] = useState<string | null>(null);
  if (!order || !spec) {
    return (
      <Modal title="Order">
        <p className="text-data text-mute">That order is no longer working.</p>
      </Modal>
    );
  }
  return (
    <Modal title={`#${order.ticket} ${ORDER_KIND_LABEL[order.kind]}`}>
      <div className="grid gap-3">
        <label className="grid gap-1 text-tick text-mute">
          Price
          <input
            className={fieldClass}
            value={price}
            onChange={(event) => setPrice(event.target.value)}
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="grid gap-1 text-tick text-mute">
            Stop loss
            <input
              className={fieldClass}
              value={sl}
              onChange={(event) => setSl(event.target.value)}
            />
          </label>
          <label className="grid gap-1 text-tick text-mute">
            Take profit
            <input
              className={fieldClass}
              value={tp}
              onChange={(event) => setTp(event.target.value)}
            />
          </label>
        </div>
        <label className="grid gap-1 text-tick text-mute">
          Volume
          <input
            className={fieldClass}
            value={volume}
            onChange={(event) => setVolume(event.target.value)}
          />
        </label>
        {error ? <p className="text-data text-down">{error}</p> : null}
        <button
          type="button"
          className="h-11 bg-accent text-on-accent"
          onClick={() => {
            const parsedSl = readOpt(sl);
            const parsedTp = readOpt(tp);
            const parsedPrice = readOpt(price);
            if (
              parsedSl === "bad" ||
              parsedTp === "bad" ||
              parsedPrice == null ||
              parsedPrice === "bad"
            ) {
              setError("Check the price and stops.");
              return;
            }
            const result = modifyOrder(ticket, parsedPrice, parsedSl, parsedTp, Number(volume));
            if (!result.ok) setError(result.error);
          }}
        >
          Modify order
        </button>
        <button
          type="button"
          className="h-11 border border-line text-down"
          onClick={() => cancelOrder(ticket)}
        >
          Cancel order
        </button>
      </div>
    </Modal>
  );
}

function OptionsDialog() {
  const leverage = useTerminal((s) => s.leverage);
  const oneClick = useTerminal((s) => s.oneClick);
  const setLeverage = useTerminal((s) => s.setLeverage);
  const setOneClick = useTerminal((s) => s.setOneClick);
  const openDialog = useTerminal((s) => s.openDialog);
  return (
    <Modal title="Options">
      <div className="grid gap-3">
        <p className="text-tick text-mute">Leverage</p>
        <div className="grid grid-cols-3 gap-2">
          {[50, 100, 200, 500, 1000, MAX_LEVERAGE].map((value) => (
            <button
              key={value}
              type="button"
              className={`h-11 text-data ${leverage === value ? "bg-accent text-on-accent" : "border border-line text-ink"}`}
              onClick={() => setLeverage(value)}
            >
              1:{value}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="h-11 border border-line text-left px-3 text-data"
          onClick={() => setOneClick(!oneClick)}
        >
          One-click trading {oneClick ? "on" : "off"}
        </button>
        <p className="text-tick text-faint">
          One-click sends a market order from Market Watch at the last volume for that symbol. There
          is no confirm step.
        </p>
        <button
          type="button"
          className="h-11 text-left text-data text-down"
          onClick={() => openDialog({ type: "reset" })}
        >
          Reset demo account…
        </button>
      </div>
    </Modal>
  );
}

function AboutDialog() {
  return (
    <Modal title="About Meridian">
      <div className="grid gap-3 text-data text-ink">
        <p>
          Meridian is a multi-asset trading desk laid out like a classic workstation: market watch,
          chart, order ticket, and a toolbox for positions, exposure, history, and the journal.
        </p>
        <p className="text-mute">
          It is not MetaTrader or a brokerage, and orders are not sent to a broker. Quotes may be
          live or indicative. Fills use the bid and ask, including the spread.
        </p>
        <ul className="grid gap-1 text-mute">
          <li>F9 opens a new order.</li>
          <li>Double-click a symbol in Market Watch to trade it.</li>
          <li>Scroll the chart to zoom. Drag to pan. Double-click to fit.</li>
          <li>Timeframes: {TIMEFRAMES.join(" ")}.</li>
          <li>Stop-out closes the worst position if margin level falls under 50%.</li>
        </ul>
      </div>
    </Modal>
  );
}

function AlertDialog({ symbol }: { symbol: string }) {
  const rev = useMarketRev();
  const addAlert = useTerminal((s) => s.addAlert);
  const spec = getSymbol(symbol);
  const quote = market.quotes[symbol];
  const mid = quote ? (quote.bid + quote.ask) / 2 : (spec?.basePrice ?? 0);
  const [price, setPrice] = useState(spec ? mid.toFixed(spec.digits) : "");
  const [direction, setDirection] = useState<"above" | "below">(
    mid >= (spec?.basePrice ?? mid) ? "above" : "below",
  );
  const [error, setError] = useState<string | null>(null);
  void rev;
  return (
    <Modal title={`Alert · ${symbol}`}>
      <div className="grid gap-3">
        <div className="grid grid-cols-2 gap-2">
          {(["above", "below"] as const).map((item) => (
            <button
              key={item}
              type="button"
              className={`h-11 text-data ${direction === item ? "bg-accent text-on-accent" : "border border-line"}`}
              onClick={() => setDirection(item)}
            >
              {item}
            </button>
          ))}
        </div>
        <label className="grid gap-1 text-tick text-mute">
          Price
          <input
            className={fieldClass}
            value={price}
            onChange={(event) => setPrice(event.target.value)}
          />
        </label>
        {error ? <p className="text-data text-down">{error}</p> : null}
        <button
          type="button"
          className="h-11 bg-accent text-on-accent"
          onClick={() => {
            const parsed = readOpt(price);
            if (parsed == null || parsed === "bad") {
              setError("Enter a price.");
              return;
            }
            addAlert(symbol, parsed, direction);
          }}
        >
          Create alert
        </button>
      </div>
    </Modal>
  );
}

function ResetDialog() {
  const resetAccount = useTerminal((s) => s.resetAccount);
  const closeDialog = useTerminal((s) => s.closeDialog);
  return (
    <Modal title="Reset demo account">
      <div className="grid gap-3">
        <p className="text-data text-ink">
          This clears positions, pending orders, history, alerts, and chart levels, and sets the
          balance back to 10,000.00 USD.
        </p>
        <button type="button" className="h-11 bg-down text-on-down" onClick={() => resetAccount()}>
          Reset account
        </button>
        <button type="button" className="h-11 border border-line" onClick={() => closeDialog()}>
          Keep trading
        </button>
      </div>
    </Modal>
  );
}

function MobileMenu() {
  const symbol = useTerminal((s) => s.symbol);
  const openDialog = useTerminal((s) => s.openDialog);
  const togglePanel = useTerminal((s) => s.togglePanel);
  const showWatch = useTerminal((s) => s.showWatch);
  const showToolbox = useTerminal((s) => s.showToolbox);
  const items = [
    { label: "New order", run: () => openDialog({ type: "order", symbol }) },
    { label: "Options", run: () => openDialog({ type: "options" }) },
    { label: "New alert", run: () => openDialog({ type: "alert", symbol, price: 0 }) },
    {
      label: showWatch ? "Hide market watch on desktop" : "Show market watch on desktop",
      run: () => togglePanel("showWatch"),
    },
    {
      label: showToolbox ? "Hide toolbox on desktop" : "Show toolbox on desktop",
      run: () => togglePanel("showToolbox"),
    },
    { label: "About", run: () => openDialog({ type: "about" }) },
    { label: "Reset demo account", run: () => openDialog({ type: "reset" }) },
  ];
  return (
    <Modal title="Menu">
      <ul>
        {items.map((item) => (
          <li key={item.label}>
            <button
              type="button"
              className="flex h-12 w-full items-center text-left text-ui hover:text-accent"
              onClick={item.run}
            >
              {item.label}
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function readOpt(raw: string): number | null | "bad" {
  const text = raw.trim();
  if (!text) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) return "bad";
  return value;
}
