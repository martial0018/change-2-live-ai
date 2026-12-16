import {
  ArrowUpDown,
  BookOpen,
  CalendarDays,
  ChartCandlestick,
  ChartColumn,
  ChartLine,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  Clock,
  Crosshair,
  DollarSign,
  FilePlus,
  Info,
  Mail,
  Menu,
  MessageSquare,
  Minus,
  MoreHorizontal,
  Newspaper,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Users,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { ChartPane } from "@/components/terminal/ChartPane";
import { hasUsableQuote, market } from "@/lib/terminal/engine";
import { formatChange, formatMoney, formatPrice, formatStamp } from "@/lib/terminal/math";
import { getSymbol, pointOf, SYMBOLS } from "@/lib/terminal/symbols";
import { useMarketRev, useTerminal } from "@/lib/terminal/store";
import { accountMetrics, floatingOf } from "@/lib/terminal/trading";
import {
  ORDER_KIND_LABEL,
  TIMEFRAMES,
  type ChartType,
  type Indicators,
  type MobilePane,
  type Timeframe,
} from "@/lib/terminal/types";

type PhonePane = "quotes" | "chart" | "trade" | "history" | "messages";

function TradeTrendIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m4 18 6-6 4 3 6-8" />
      <circle cx="4" cy="18" r="2" fill="currentColor" stroke="none" />
      <circle cx="10" cy="12" r="2" fill="currentColor" stroke="none" />
      <circle cx="20" cy="7" r="2" fill="currentColor" stroke="none" />
    </svg>
  );
}

function PhoneChartIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 3v4m0 7v7M18 1v4m0 8v10" />
      <rect x="3" y="7" width="6" height="7" rx="0.5" />
      <rect x="15" y="5" width="6" height="8" rx="0.5" />
    </svg>
  );
}

function BalanceOperationsIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="1.5" y="4.5" width="21" height="15" rx="1.5" />
      <path d="M1 10h22" strokeWidth="4" strokeLinecap="butt" />
    </svg>
  );
}

const NAV: {
  id: PhonePane;
  label: string;
  icon: typeof ArrowUpDown | typeof TradeTrendIcon | typeof PhoneChartIcon;
}[] = [
  { id: "quotes", label: "Quotes", icon: ArrowUpDown },
  { id: "chart", label: "Charts", icon: PhoneChartIcon },
  { id: "trade", label: "Trade", icon: TradeTrendIcon },
  { id: "history", label: "History", icon: Clock },
  { id: "messages", label: "Messages", icon: MessageSquare },
];

const QUICK_PERIODS: Timeframe[] = ["M1", "M5", "M15", "M30", "H1", "H4", "D1"];

type HistPeriod = "day" | "week" | "month" | "quarter" | "all";

const HIST_PERIODS: HistPeriod[] = ["day", "week", "month", "quarter", "all"];

const HIST_PERIOD_LABEL: Record<HistPeriod, string> = {
  day: "Today",
  week: "Last 7 days",
  month: "Last 30 days",
  quarter: "Last 90 days",
  all: "All time",
};

const HIST_SPAN: Record<HistPeriod, number> = {
  day: 86_400_000,
  week: 7 * 86_400_000,
  month: 30 * 86_400_000,
  quarter: 90 * 86_400_000,
  all: 0,
};

const CHARTS: { id: ChartType; label: string; icon: typeof ChartCandlestick }[] = [
  { id: "candle", label: "Candlesticks", icon: ChartCandlestick },
  { id: "bar", label: "Bars", icon: ChartColumn },
  { id: "line", label: "Line", icon: ChartLine },
];

const INDICATORS: { key: keyof Indicators; label: string }[] = [
  { key: "sma", label: "Moving Average" },
  { key: "ema", label: "Exponential MA" },
  { key: "bb", label: "Bollinger Bands" },
  { key: "rsi", label: "RSI" },
  { key: "macd", label: "MACD" },
];

function asPane(value: MobilePane): PhonePane {
  if (value === "watch" || value === "quotes") return "quotes";
  if (value === "chart" || value === "trade" || value === "history" || value === "messages")
    return value;
  return "quotes";
}

function clock(ms: number): string {
  if (!ms) return "--:--:--";
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function mt5Grouped(n: number, digits: number): string {
  if (!Number.isFinite(n)) return "—";
  const sign = n < 0 ? "-" : "";
  const [whole, frac] = Math.abs(n).toFixed(digits).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return frac == null ? `${sign}${grouped}` : `${sign}${grouped}.${frac}`;
}

function mt5Money(n: number): string {
  return mt5Grouped(n, 2);
}

function mt5Stamp(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function moneyTone(n: number): string {
  if (n < 0) return "text-down";
  if (n > 0) return "text-up";
  return "text-ink";
}

function describeFeed(feed = market.feedStatus): string {
  if (feed.source === "Biquote") {
    const state = feed.connected ? "Biquote live bid/ask quotes" : "Biquote disconnected";
    return `${state}.${feed.error ? ` ${feed.error}` : ""}`;
  }
  if (feed.source === "FBS MT5") {
    const state = feed.connected ? "FBS MT5 live quotes" : "FBS MT5 disconnected";
    return `${state}.${feed.error ? ` ${feed.error}` : ""}`;
  }
  const reason = feed.error
    ? `Live quotes unavailable: ${feed.error}.`
    : "Live quotes are not configured.";
  return `Simulated prices. ${reason}`;
}

function feedBadgeText(feed = market.feedStatus): string {
  if (feed.source === "Biquote") {
    return feed.connected ? (feed.unavailable.length > 0 ? "PART" : "LIVE") : "OFF";
  }
  return feed.source === "FBS MT5" ? (feed.connected ? "FBS" : "OFF") : "SIM";
}

function BigPrice({ value, digits, up }: { value: number; digits: number; up: boolean }) {
  const text = formatPrice(value, digits);
  const head = text.slice(0, -1);
  const tail = text.slice(-1);
  return (
    <span className={`font-semibold tabular-nums ${up ? "text-quote-up" : "text-quote-down"}`}>
      <span className="text-xl">{head}</span>
      <sup className="text-tick">{tail}</sup>
    </span>
  );
}

export function PhoneApp() {
  const rev = useMarketRev();
  const storedPane = useTerminal((s) => s.mobilePane);
  const setMobilePane = useTerminal((s) => s.setMobilePane);
  const symbol = useTerminal((s) => s.symbol);
  const selectSymbol = useTerminal((s) => s.selectSymbol);
  const openDialog = useTerminal((s) => s.openDialog);
  const toast = useTerminal((s) => s.toast);
  const book = useTerminal((s) => s.positions);
  const balance = useTerminal((s) => s.balance);
  const leverage = useTerminal((s) => s.leverage);
  const hydrated = useTerminal((s) => s.hydrated);
  const messages = useTerminal((s) => s.journal.length);
  const [menu, setMenu] = useState(false);
  const [search, setSearch] = useState(false);
  const [editingWatchlist, setEditingWatchlist] = useState(false);
  const [watchlist, setWatchlist] = useState(() => SYMBOLS.map((item) => item.id));
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [byProfit, setByProfit] = useState(false);
  const [histSymbol, setHistSymbol] = useState<string | null>(null);
  const [histSort, setHistSort] = useState<"time" | "profit">("time");
  const [histPeriod, setHistPeriod] = useState<HistPeriod>("quarter");
  const [histPick, setHistPick] = useState(false);
  const [histReport, setHistReport] = useState(false);
  const pane = asPane(storedPane);
  const feed = market.feedStatus;
  const floating = hydrated ? accountMetrics(book, market.quotes, balance, leverage).floating : 0;

  const titles: Record<PhonePane, string> = {
    quotes: "Quotes",
    chart: "Charts",
    trade: "Trade",
    history: "History",
    messages: "Messages",
  };

  return (
    <div className={`flex h-full min-h-0 flex-col ${pane === "history" ? "mt5-history" : ""}`}>
      <header
        className={`${pane === "chart" ? "hidden" : "flex"} shrink-0 items-center ${pane === "history" ? "h-[72px] gap-0 px-3" : pane === "trade" ? "h-16 gap-1 px-1" : "gap-1 px-1"} ${pane === "history" || pane === "trade" ? "" : "border-b border-line"}`}
      >
        <button
          type="button"
          className="flex size-11 items-center justify-center text-ink"
          aria-label="Menu"
          onClick={() => setMenu(true)}
        >
          <Menu className="size-5" />
        </button>
        <div
          className={`min-w-0 flex-1 ${pane === "trade" ? "" : "py-2"} ${pane === "quotes" ? "flex items-center gap-2" : ""}`}
        >
          <h1
            className={`truncate ${pane === "history" ? "text-lg font-normal leading-tight" : pane === "trade" ? "text-base font-normal leading-tight" : pane === "quotes" ? "text-xl font-normal leading-tight" : "text-ui font-medium leading-none"}`}
          >
            {titles[pane]}
          </h1>
          {pane === "trade" && hydrated && book.length > 0 ? (
            <p
              className={`mt-0.5 truncate text-xl font-semibold leading-tight tabular-nums ${floating >= 0 ? "text-accent" : "text-down"}`}
            >
              {mt5Money(floating)} USD
            </p>
          ) : null}
          {pane === "history" ? (
            <button
              type="button"
              className="mt-0.5 block max-w-full truncate text-left text-xl leading-tight text-[#888888]"
              onClick={() => setHistPick(true)}
            >
              {histSymbol ?? "All symbols"}
            </button>
          ) : null}
        </div>
        {pane === "quotes" ? (
          <button
            type="button"
            className="flex size-11 items-center justify-center text-ink"
            aria-label={search ? "Close symbol search" : "Add symbol"}
            onClick={() => {
              setSearch((open) => !open);
              setEditingWatchlist(false);
              setQuery("");
            }}
          >
            {search ? <X className="size-5" /> : <Plus className="size-7" />}
          </button>
        ) : null}
        {pane === "quotes" ? (
          <button
            type="button"
            className={`flex size-11 items-center justify-center ${editingWatchlist ? "text-accent" : "text-ink"}`}
            aria-label={editingWatchlist ? "Finish editing symbols" : "Edit symbols"}
            aria-pressed={editingWatchlist}
            onClick={() => {
              setEditingWatchlist((editing) => !editing);
              setSearch(false);
              setQuery("");
            }}
          >
            <Pencil className="size-6" />
          </button>
        ) : null}
        {pane === "trade" ? (
          <>
            <button
              type="button"
              className="flex size-11 items-center justify-center text-[#514b4b]"
              aria-label="Balance operations unavailable in demo mode"
              title="Balance operations are unavailable in demo mode"
              disabled
            >
              <BalanceOperationsIcon className="size-6" />
            </button>
            <button
              type="button"
              className="flex size-11 items-center justify-center text-[#514b4b]"
              aria-label="Sort positions"
              onClick={() => setByProfit((value) => !value)}
            >
              <ArrowUpDown className="size-6" />
            </button>
            <button
              type="button"
              className="flex size-11 items-center justify-center text-[#514b4b]"
              aria-label="New order"
              onClick={() => openDialog({ type: "order", symbol })}
            >
              <FilePlus className="size-6" />
            </button>
          </>
        ) : null}
        {pane === "history" ? (
          <>
            <button
              type="button"
              className="flex size-11 items-center justify-center text-[#514b4b]"
              aria-label="Balance operations"
            >
              <span className="relative flex size-7 items-center justify-center">
                <RefreshCw className="size-7" />
                <DollarSign className="absolute size-3" strokeWidth={2.5} />
              </span>
            </button>
            <button
              type="button"
              className="flex size-11 items-center justify-center text-[#514b4b]"
              aria-label="Sort history"
              onClick={() => setHistSort((value) => (value === "time" ? "profit" : "time"))}
            >
              <ArrowUpDown className="size-7" />
            </button>
            <button
              type="button"
              className="flex size-11 items-center justify-center text-[#514b4b]"
              aria-label={`History period: ${HIST_PERIOD_LABEL[histPeriod]}`}
              title={`History period: ${HIST_PERIOD_LABEL[histPeriod]}`}
              onClick={() =>
                setHistPeriod(
                  (value) => HIST_PERIODS[(HIST_PERIODS.indexOf(value) + 1) % HIST_PERIODS.length],
                )
              }
            >
              <CalendarDays className="size-7" />
            </button>
            <button
              type="button"
              className="flex size-11 items-center justify-center text-[#514b4b]"
              aria-label="Trade report"
              onClick={() => setHistReport(true)}
            >
              <svg viewBox="0 0 24 24" className="size-7" fill="currentColor" aria-hidden="true">
                <g transform="translate(3.4 3.5) scale(0.42)">
                  <path d="M22 0h6v22h-1l-4 5h-1zM11 8h6v16h-1l-1-2h-2l-1 1h-1zM0 17h7v12h-1l-4 5H0zM30 17h11v10h-4v-2h-2v1h-1v1h-1v1h-1v1h-1v1h-1v1h-1v1h-1v1h-1v1h-3v-1h-1v-1h-1v-1h-1v-1h-3v1h-1v1h-1v1h-1v1h-1v1H8v-1h1v-1h1v-1h1v-1h1v-1h1v-1h1v-1h2l2 3h2v1l3 2v-1h1v-1h1v-1h1v-1h1v-1h1v-1h1v-1h1v-1h1v-1h1v-1h1v-1h-3z" />
                </g>
              </svg>
            </button>
          </>
        ) : null}
      </header>
      {pane === "quotes" && feed.source === "simulated" && feed.error ? (
        <div
          role="status"
          className="shrink-0 border-b border-[#f0dfc0] bg-[#fff8e9] px-3 py-1.5 text-[11px] leading-4 text-[#805d29]"
          title={feed.error}
        >
          Biquote unavailable — showing simulated prices
        </div>
      ) : null}
      {pane === "quotes" &&
      feed.source === "Biquote" &&
      feed.error &&
      feed.unavailable.length === 0 ? (
        <div
          role="status"
          className="shrink-0 border-b border-[#f0dfc0] bg-[#fff8e9] px-3 py-1.5 text-[11px] leading-4 text-[#805d29]"
        >
          {feed.error}
        </div>
      ) : null}
      {search && pane === "quotes" ? (
        <label className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-3">
          <span className="sr-only">Find symbol</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find symbol"
            className="h-11 min-w-0 flex-1 text-data outline-none placeholder:text-faint"
          />
        </label>
      ) : null}
      <div className="min-h-0 flex-1">
        {pane === "quotes" ? (
          <Quotes
            query={query}
            watchlist={watchlist}
            searching={search}
            editing={editingWatchlist}
            onPick={(id) => {
              if (search && !watchlist.includes(id)) {
                setWatchlist((current) => [...current, id]);
                setSearch(false);
                setQuery("");
                return;
              }
              setPicked(id);
            }}
            onRemove={(id) => setWatchlist((current) => current.filter((item) => item !== id))}
          />
        ) : null}
        {pane === "chart" ? <PhoneChart onOpenMenu={() => setMenu(true)} /> : null}
        {pane === "trade" ? <PhoneTrade byProfit={byProfit} /> : null}
        {pane === "history" ? (
          <PhoneHistory
            symbol={histSymbol}
            sort={histSort}
            period={histPeriod}
            report={histReport}
            onCloseReport={() => setHistReport(false)}
          />
        ) : null}
        {pane === "messages" ? <PhoneMessages /> : null}
      </div>
      {toast ? (
        <div
          role="status"
          className="shrink-0 border-t border-line bg-raised px-3 py-2 text-data text-ink"
        >
          {toast}
        </div>
      ) : null}
      <nav
        className="grid shrink-0 grid-cols-5 border-t border-line bg-panel pb-safe"
        aria-label="Sections"
      >
        {NAV.map((item) => {
          const active = pane === item.id;
          const Icon = item.icon;
          const badge = item.id === "messages" && messages > 0 ? Math.min(messages, 9) : 0;
          const flat = Math.abs(floating) < 0.005;
          return (
            <button
              key={item.id}
              type="button"
              className={`flex h-14 flex-col items-center justify-center gap-0.5 text-ui ${active ? "font-semibold text-accent" : "text-mute"}`}
              aria-label={item.id === "trade" ? "Trade" : undefined}
              onClick={() => setMobilePane(item.id)}
            >
              <span className="relative">
                <Icon className="size-5" />
                {item.id === "messages" && messages > 0 ? (
                  <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-down px-1 text-tick text-on-down">
                    {badge}
                  </span>
                ) : null}
              </span>
              {item.id === "trade" ? (
                <span
                  className={`rounded-full px-2 py-0.5 leading-none ${flat ? "bg-line text-mute" : floating > 0 ? "bg-line text-accent" : "bg-line text-down"}`}
                >
                  {hydrated ? mt5Money(floating) : "0.00"}
                </span>
              ) : (
                item.label
              )}
            </button>
          );
        })}
      </nav>
      {picked ? (
        <div
          className="mt5-scrim fixed inset-0 z-30 flex items-end"
          onClick={() => setPicked(null)}
        >
          <div
            className="w-full border-t border-line bg-panel pb-safe"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="border-b border-line px-4 py-3 text-ui font-semibold">{picked}</p>
            <button
              type="button"
              className="h-12 w-full px-4 text-left text-ui"
              onClick={() => {
                selectSymbol(picked);
                setMobilePane("chart");
                setPicked(null);
              }}
            >
              Chart
            </button>
            <button
              type="button"
              className="h-12 w-full border-t border-line px-4 text-left text-ui"
              onClick={() => {
                selectSymbol(picked);
                openDialog({ type: "order", symbol: picked });
                setPicked(null);
              }}
            >
              New order
            </button>
            <button
              type="button"
              className="h-12 w-full border-t border-line px-4 text-left text-ui"
              onClick={() => {
                openDialog({ type: "alert", symbol: picked, price: 0 });
                setPicked(null);
              }}
            >
              Alert
            </button>
            <button
              type="button"
              className="h-12 w-full border-t border-line px-4 text-left text-ui text-mute"
              onClick={() => setPicked(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {menu ? <PhoneMenu onClose={() => setMenu(false)} onSelectPane={setMobilePane} /> : null}
      {histPick ? (
        <div
          className="mt5-scrim fixed inset-0 z-30 flex items-end"
          onClick={() => setHistPick(false)}
        >
          <div
            className="max-h-[70%] w-full overflow-auto border-t border-line bg-panel pb-safe"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="border-b border-line px-4 py-3 text-ui font-medium">Symbols</p>
            <button
              type="button"
              className={`h-12 w-full border-b border-line px-4 text-left text-data ${histSymbol == null ? "text-accent" : "text-ink"}`}
              onClick={() => {
                setHistSymbol(null);
                setHistPick(false);
              }}
            >
              All symbols
            </button>
            {SYMBOLS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`h-12 w-full border-b border-line px-4 text-left text-data ${histSymbol === item.id ? "text-accent" : "text-ink"}`}
                onClick={() => {
                  setHistSymbol(item.id);
                  setHistPick(false);
                }}
              >
                {item.id}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Quotes({
  query,
  watchlist,
  searching,
  editing,
  onPick,
  onRemove,
}: {
  query: string;
  watchlist: string[];
  searching: boolean;
  editing: boolean;
  onPick: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const rev = useMarketRev();
  const positions = useTerminal((s) => s.positions);
  void rev;
  const needle = query.trim().toLowerCase();
  const categoryOrder = ["forex", "metals", "energy", "indices", "crypto"];
  const rows = SYMBOLS.filter((spec) => {
    if (!hasUsableQuote(spec.id)) return false;
    if (!searching && !watchlist.includes(spec.id)) return false;
    if (!needle) return true;
    return (
      spec.id.toLowerCase().includes(needle) || spec.description.toLowerCase().includes(needle)
    );
  }).sort((left, right) => {
    const categoryDifference =
      categoryOrder.indexOf(left.category) - categoryOrder.indexOf(right.category);
    return categoryDifference || left.id.localeCompare(right.id);
  });
  if (rows.length === 0) {
    return (
      <p className="px-4 py-8 text-center text-data text-mute">
        {searching ? "No symbols match." : "No symbols with quotes are available."}
      </p>
    );
  }
  return (
    <ul className="h-full overflow-auto scroll-thin">
      {rows.map((spec) => {
        const quote = market.quotes[spec.id];
        const inWatchlist = watchlist.includes(spec.id);
        const live = hasUsableQuote(spec.id);
        const bid = live && quote ? quote.bid : spec.basePrice;
        const ask = live && quote ? quote.ask : spec.basePrice;
        const open = market.sessionOpen[spec.id] ?? spec.basePrice;
        const mid = (bid + ask) / 2;
        const pct = live ? (quote?.dayChangePercent ?? ((mid - open) / open) * 100) : 0;
        const points = live ? Math.round((mid - open) / pointOf(spec.digits)) : 0;
        const spread =
          live && quote
            ? Math.round((quote.ask - quote.bid) / pointOf(spec.digits))
            : spec.spreadPoints;
        const up = pct >= 0;
        const held = positions.filter((pos) => pos.symbol === spec.id);
        const heldProfit = held.reduce((sum, pos) => sum + floatingOf(pos, market.quotes), 0);
        return (
          <li key={spec.id} className="relative border-b border-line">
            {editing && inWatchlist ? (
              <button
                type="button"
                className="absolute left-2 top-1/2 z-10 flex size-8 -translate-y-1/2 items-center justify-center rounded-full bg-white text-down shadow-sm"
                aria-label={`Remove ${spec.id} from symbols`}
                onClick={() => onRemove(spec.id)}
              >
                <Minus className="size-5" />
              </button>
            ) : null}
            <button
              type="button"
              className="grid min-h-20 w-full grid-cols-[40px_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,0.9fr)] items-center gap-x-1.5 px-3 py-2 text-left active:bg-raised"
              onClick={() => onPick(spec.id)}
            >
              <CurrencyFlags symbol={spec.id} />
              <span className="min-w-0 self-stretch py-1">
                {live ? (
                  <span className="flex items-baseline gap-1.5 whitespace-nowrap text-data tabular-nums">
                    <span className={pct >= 0 ? "text-quote-up" : "text-quote-down"}>
                      {formatChange(pct)}
                    </span>
                    <span className="text-mute">{points > 0 ? `+${points}` : points}</span>
                  </span>
                ) : (
                  <span className="block text-data text-mute">No live quote</span>
                )}
                <span className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap">
                  <span className="text-[17px] font-semibold leading-5">{spec.id}</span>
                  {held.length > 0 ? (
                    <span
                      aria-label={heldProfit >= 0 ? "Open profit" : "Open loss"}
                      className={`inline-block size-0 border-x-[5px] border-b-[8px] border-x-transparent ${heldProfit >= 0 ? "border-b-accent" : "rotate-180 border-b-down"}`}
                    />
                  ) : null}
                  {searching && !inWatchlist ? (
                    <span className="inline-flex items-center gap-0.5 text-data font-medium text-accent">
                      <Plus className="size-3" aria-hidden="true" />
                      <span className="sr-only">Tap to add</span>
                    </span>
                  ) : null}
                </span>
                <span className="mt-1 block text-data leading-4 text-mute">
                  {live ? clock(quote?.time ?? 0) : "No live quote"}
                  {live ? (
                    <>
                      <span className="mx-1 text-faint">↔</span>
                      {spread}
                    </>
                  ) : null}
                </span>
              </span>
              <span className="min-w-0 text-right">
                {live ? (
                  <>
                    <BigPrice value={bid} digits={spec.digits} up={up} />
                    <span className="mt-0.5 block whitespace-nowrap text-data leading-4 text-mute">
                      L: {quote?.low == null ? "—" : formatPrice(quote.low, spec.digits)}
                    </span>
                  </>
                ) : (
                  <span className="block text-xl text-faint">—</span>
                )}
              </span>
              <span className="min-w-0 text-right">
                {live ? (
                  <>
                    <BigPrice value={ask} digits={spec.digits} up={up} />
                    <span className="mt-0.5 block whitespace-nowrap text-data leading-4 text-mute">
                      H: {quote?.high == null ? "—" : formatPrice(quote.high, spec.digits)}
                    </span>
                  </>
                ) : (
                  <span className="block text-xl text-faint">—</span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function CurrencyFlags({ symbol }: { symbol: string }) {
  const codes =
    symbol === "US30" || symbol === "US500" || symbol === "NAS100"
      ? ["USD", "USD"]
      : symbol === "GER40"
        ? ["DE", "EUR"]
        : symbol === "USOIL"
          ? ["USD", "USD"]
          : [symbol.slice(0, 3), symbol.slice(3, 6)];
  return (
    <span className="flex w-10 items-center -space-x-2" aria-label={`${codes[0]} / ${codes[1]}`}>
      {codes.map((code, index) => (
        <span
          key={`${code}-${index}`}
          className={`relative size-6 shrink-0 overflow-hidden rounded-full border border-white bg-raised ${index === 0 ? "z-10" : ""}`}
        >
          <CurrencyFlag code={code} />
        </span>
      ))}
    </span>
  );
}

function CurrencyFlag({ code }: { code: string }) {
  const flagCodes = ["AUD", "CAD", "CHF", "DE", "EUR", "GBP", "JPY", "NZD", "USD"];
  if (!flagCodes.includes(code)) {
    const label = code === "XAU" ? "Au" : code === "XAG" ? "Ag" : code === "BTC" ? "₿" : "Ξ";
    return (
      <span className="grid size-full place-items-center text-[10px] font-semibold text-mute">
        {label}
      </span>
    );
  }
  return (
    <svg
      viewBox="0 0 28 28"
      className="size-full"
      aria-hidden="true"
      focusable="false"
      preserveAspectRatio="xMidYMid slice"
    >
      {code === "AUD" || code === "NZD" ? (
        <g>
          <rect width="28" height="28" fill="#012169" />
          <g transform="scale(.43)">
            <UnionJack />
          </g>
          {code === "AUD" ? (
            <g fill="#fff">
              <circle cx="20" cy="8" r="1.1" />
              <circle cx="16" cy="15" r="1" />
              <circle cx="23" cy="16" r="1" />
              <circle cx="19" cy="22" r="1" />
              <circle cx="25" cy="23" r=".8" />
            </g>
          ) : (
            <g fill="#e21a35" stroke="#fff" strokeWidth=".7">
              <path d="m19 7 1.4 2.8-1.4 2.8-1.4-2.8z" />
              <path d="m24 13 1.4 2.8-1.4 2.8-1.4-2.8z" />
              <path d="m19 20 1.4 2.8-1.4 2.8-1.4-2.8z" />
              <path d="m14 14 1.4 2.8-1.4 2.8-1.4-2.8z" />
            </g>
          )}
        </g>
      ) : null}
      {code === "GBP" ? <UnionJack /> : null}
      {code === "USD" ? (
        <g>
          {Array.from({ length: 13 }, (_, index) => (
            <rect
              key={index}
              y={(index * 28) / 13}
              width="28"
              height={28 / 13 + 0.1}
              fill={index % 2 === 0 ? "#b22234" : "#fff"}
            />
          ))}
          <rect width="12" height="15" fill="#3c3b6e" />
          <g fill="#fff">
            {[3, 7, 11].flatMap((y) =>
              [3, 7, 11].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r=".6" />),
            )}
          </g>
        </g>
      ) : null}
      {code === "CAD" ? (
        <g>
          <rect width="28" height="28" fill="#fff" />
          <path d="M0 0h7v28H0zM21 0h7v28h-7z" fill="#d80621" />
          <path
            d="m14 5 1.4 3.2 2.2-1 .1 3 2.2.8-2 2.2 1.2 1.6-3 .2.4 4.1-2.5-1.4-2.5 1.4.4-4.1-3-.2 1.2-1.6-2-2.2 2.2-.8.1-3 2.2 1z"
            fill="#d80621"
          />
        </g>
      ) : null}
      {code === "CHF" ? (
        <g>
          <rect width="28" height="28" fill="#d52b1e" />
          <path d="M11 5h6v6h6v6h-6v6h-6v-6H5v-6h6z" fill="#fff" />
        </g>
      ) : null}
      {code === "JPY" ? (
        <g>
          <rect width="28" height="28" fill="#fff" />
          <circle cx="14" cy="14" r="6" fill="#bc002d" />
        </g>
      ) : null}
      {code === "EUR" ? (
        <g>
          <rect width="28" height="28" fill="#003399" />
          {Array.from({ length: 8 }, (_, index) => {
            const angle = (index / 8) * Math.PI * 2;
            return (
              <circle
                key={index}
                cx={14 + Math.cos(angle) * 7}
                cy={14 + Math.sin(angle) * 7}
                r="1"
                fill="#ffcc00"
              />
            );
          })}
        </g>
      ) : null}
      {code === "DE" ? (
        <g>
          <rect width="28" height="9.4" fill="#000" />
          <rect y="9.3" width="28" height="9.4" fill="#d00" />
          <rect y="18.6" width="28" height="9.4" fill="#ffce00" />
        </g>
      ) : null}
    </svg>
  );
}

function UnionJack() {
  return (
    <g>
      <rect width="28" height="28" fill="#012169" />
      <path d="M0 0 28 28M28 0 0 28" stroke="#fff" strokeWidth="6" />
      <path d="M0 0 28 28M28 0 0 28" stroke="#c8102e" strokeWidth="2" />
      <path d="M14 0v28M0 14h28" stroke="#fff" strokeWidth="9" />
      <path d="M14 0v28M0 14h28" stroke="#c8102e" strokeWidth="4" />
    </g>
  );
}

function PhoneChart({ onOpenMenu }: { onOpenMenu: () => void }) {
  const symbol = useTerminal((s) => s.symbol);
  const spec = getSymbol(symbol);
  const timeframe = useTerminal((s) => s.timeframe);
  const setTimeframe = useTerminal((s) => s.setTimeframe);
  const chartType = useTerminal((s) => s.chartType);
  const setChartType = useTerminal((s) => s.setChartType);
  const tool = useTerminal((s) => s.tool);
  const setTool = useTerminal((s) => s.setTool);
  const indicators = useTerminal((s) => s.indicators);
  const toggleIndicator = useTerminal((s) => s.toggleIndicator);
  const oneClick = useTerminal((s) => s.oneClick);
  const hydrated = useTerminal((s) => s.hydrated);
  const volumeBySymbol = useTerminal((s) => s.volumeBySymbol);
  const setSymbolVolume = useTerminal((s) => s.setSymbolVolume);
  const placeMarket = useTerminal((s) => s.placeMarket);
  const openDialog = useTerminal((s) => s.openDialog);
  const rev = useMarketRev();
  const selectSymbol = useTerminal((s) => s.selectSymbol);
  const [indi, setIndi] = useState(false);
  const [periods, setPeriods] = useState(false);
  const [symbolsOpen, setSymbolsOpen] = useState(false);
  void rev;

  useEffect(() => {
    setTimeframe("M5");
    setChartType("candle");
    setTool("cross");
    useTerminal.setState((state) => ({
      indicators: { sma: false, ema: false, bb: false, rsi: false, macd: false },
    }));
  }, [setTimeframe, setChartType, setTool]);

  const volume = volumeBySymbol[symbol] ?? spec?.defaultVolume ?? 0.1;
  const quote = market.quotes[symbol];
  const feed = market.feedStatus;
  const feedLabel = describeFeed(feed);
  const feedBadge = feedBadgeText(feed);
  const live = hasUsableQuote(symbol);
  const step = (spec?.defaultVolume ?? 0.1) >= 1 ? 0.1 : 0.01;

  const nudge = (dir: number) => {
    const next = Math.min(100, Math.max(0.01, Math.round((volume + dir * step) * 100) / 100));
    setSymbolVolume(symbol, next);
  };

  const trade = (side: "buy" | "sell") => {
    if (!oneClick) {
      openDialog({ type: "order", symbol });
      return;
    }
    placeMarket({ symbol, side, volume, sl: null, tp: null, comment: "" });
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#f7f7f7]">
      <div className="relative h-16 shrink-0 border-b border-[#d4d4d4] bg-[#fbfbfb] text-[#4a4a4a]">
        <button
          type="button"
          className="absolute inset-y-0 left-0 flex w-[11.3%] items-center justify-center"
          aria-label="Menu"
          onClick={onOpenMenu}
        >
          <Menu className="size-6" strokeWidth={2.1} />
        </button>
        <span
          className={`absolute left-[12.3%] top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-[9px] font-semibold leading-none ${
            feed.connected
              ? "bg-up/10 text-up"
              : feed.source !== "simulated"
                ? "bg-down/10 text-down"
                : "bg-[#d58e28]/10 text-[#b9781e]"
          }`}
          aria-label={feedLabel}
          title={feedLabel}
        >
          {feedBadge}
        </span>
        <div className="absolute inset-y-0 left-[27.5%] right-0 grid grid-cols-5 items-center">
          <button
            type="button"
            className="flex h-16 items-center justify-center"
            aria-label="Crosshair"
            onClick={() => setTool(tool === "cross" ? "hline" : "cross")}
          >
            <svg
              viewBox="0 0 32 32"
              className="size-[26px] translate-x-px"
              fill="none"
              stroke="#4a4a4a"
              strokeWidth="2.4"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M16 4.5V10M16 22v5.5M4.5 16H10M22 16h5.5" />
              <circle cx="16" cy="16" r="1.25" fill="#4a4a4a" stroke="none" />
            </svg>
          </button>
          <button
            type="button"
            className="flex h-16 items-center justify-center"
            aria-label="Indicators"
            onClick={() => setIndi((open) => !open)}
          >
            <svg
              viewBox="0 0 32 32"
              className="size-6"
              fill="none"
              stroke="#4a4a4a"
              strokeWidth="4.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M7 15c2.5 0 2.5-7 5-7s3.5 15 7 15 3-10 6-10" />
              <path d="M1 19l11-4M19 13l11.5-4M4 28l3-8M24 5l6-3" />
            </svg>
          </button>
          <button
            type="button"
            className="h-16 text-base font-medium text-[#4a4a4a]"
            onClick={() => setPeriods(true)}
          >
            {timeframe}
          </button>
          <button
            type="button"
            className="flex h-16 items-center justify-center"
            aria-label="Chart history"
            onClick={() => setPeriods(true)}
          >
            <svg viewBox="0 0 32 32" className="size-8" fill="none" aria-hidden="true">
              <path d="M14.5 6.2a10 10 0 0 0 0 19.6" stroke="#d55047" strokeWidth="4.3" />
              <path d="M17.5 6.2a10 10 0 0 1 0 19.6" stroke="#4281d1" strokeWidth="4.3" />
              <path
                d="M16 10v6l4 4.5"
                stroke="#b8c0cb"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            className="flex h-16 items-center justify-center"
            aria-label="Tile chart"
            onClick={() => setSymbolsOpen(true)}
          >
            <svg viewBox="0 0 34 32" className="size-9" fill="none" aria-hidden="true">
              <path d="M6 7h11v18H6a3 3 0 0 1-3-3V10a3 3 0 0 1 3-3Z" fill="#df5b52" />
              <path d="M17 7h11a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H17Z" fill="#4d82c4" />
              <path d="M17 7v18" stroke="#fff" strokeWidth="1.5" />
              <rect
                x="9.5"
                y="10.5"
                width="15"
                height="11"
                rx="5.5"
                fill="#fff"
                stroke="#e5e8e9"
                strokeWidth="0.6"
              />
              <rect x="12" y="13" width="10" height="6" rx="3" fill="#b9c3c8" />
            </svg>
          </button>
        </div>
      </div>
      <div className="grid h-11 shrink-0 grid-cols-[28%_42%_30%] items-stretch border-b border-[#d4d4d4] bg-[#eef0f2]">
        <button
          type="button"
          disabled={!hydrated || !live}
          className={`px-2 pt-1 text-left text-white ${hydrated && live ? "bg-[#e54d53]" : "bg-[#b9bdc5]"}`}
          onClick={() => trade("sell")}
        >
          <span className="block text-xs font-semibold">SELL</span>
          <span className="block text-right font-semibold tabular-nums leading-5">
            {quote && spec ? (
              <>
                <span className="text-xl">{formatPrice(quote.bid, spec.digits).slice(0, -1)}</span>
                <sup className="text-sm">{formatPrice(quote.bid, spec.digits).slice(-1)}</sup>
              </>
            ) : (
              "—"
            )}
          </span>
        </button>
        <div className="flex items-center justify-center gap-1 bg-white text-[#333]">
          <button
            type="button"
            className="flex size-8 items-center justify-center"
            aria-label="Decrease volume"
            onClick={() => nudge(-1)}
          >
            <ChevronDown className="size-6 text-[#707070]" />
          </button>
          <span className="w-14 text-center font-mono text-xl">
            {Number(volume.toFixed(2)).toString()}
          </span>
          <button
            type="button"
            className="flex size-8 items-center justify-center"
            aria-label="Increase volume"
            onClick={() => nudge(1)}
          >
            <ChevronUp className="size-6 text-[#222]" />
          </button>
        </div>
        <button
          type="button"
          disabled={!hydrated || !live}
          className={`px-2 pt-1 text-left text-white ${hydrated && live ? "bg-[#e54d53]" : "bg-[#b9bdc5]"}`}
          onClick={() => trade("buy")}
        >
          <span className="block text-xs font-semibold">BUY</span>
          <span className="block text-right font-semibold tabular-nums leading-5">
            {quote && spec ? (
              <>
                <span className="text-xl">{formatPrice(quote.ask, spec.digits).slice(0, -1)}</span>
                <sup className="text-sm">{formatPrice(quote.ask, spec.digits).slice(-1)}</sup>
              </>
            ) : (
              "—"
            )}
          </span>
        </button>
      </div>
      {indi ? (
        <ul className="shrink-0 border-b border-line bg-raised py-1">
          {INDICATORS.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                className="flex h-11 w-full items-center justify-between px-3 text-data"
                onClick={() => toggleIndicator(item.key)}
              >
                <span>{item.label}</span>
                <span className={indicators[item.key] ? "text-accent" : "text-faint"}>
                  {indicators[item.key] ? "On" : "Off"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="min-h-0 flex-1">
        <ChartPane chrome="phone" />
      </div>
      {periods ? (
        <div
          className="mt5-scrim fixed inset-0 z-30 flex items-end"
          onClick={() => setPeriods(false)}
        >
          <div
            className="w-full border-t border-line bg-panel pb-safe"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="border-b border-line px-4 py-3 text-ui font-medium">Periods</p>
            <div className="grid grid-cols-4 gap-px bg-line">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  className={`h-12 bg-panel font-mono text-data ${timeframe === tf ? "text-accent" : "text-ink"}`}
                  onClick={() => {
                    setTimeframe(tf);
                    setPeriods(false);
                  }}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
      {symbolsOpen ? (
        <div
          className="mt5-scrim fixed inset-0 z-30 flex items-end"
          onClick={() => setSymbolsOpen(false)}
        >
          <div
            className="max-h-[70%] w-full overflow-auto border-t border-line bg-panel pb-safe"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="border-b border-line px-4 py-3 text-ui font-medium">Symbol</p>
            {SYMBOLS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`h-12 w-full border-b border-line px-4 text-left text-data ${item.id === symbol ? "text-accent" : "text-ink"}`}
                onClick={() => {
                  selectSymbol(item.id);
                  setSymbolsOpen(false);
                }}
              >
                {item.id}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function PhoneTrade({ byProfit }: { byProfit: boolean }) {
  const rev = useMarketRev();
  const hydrated = useTerminal((s) => s.hydrated);
  const positions = useTerminal((s) => s.positions);
  const orders = useTerminal((s) => s.orders);
  const balance = useTerminal((s) => s.balance);
  const leverage = useTerminal((s) => s.leverage);
  const closePosition = useTerminal((s) => s.closePosition);
  const closeAll = useTerminal((s) => s.closeAll);
  const cancelOrder = useTerminal((s) => s.cancelOrder);
  const openDialog = useTerminal((s) => s.openDialog);
  const [more, setMore] = useState(false);
  const [focus, setFocus] = useState<number | null>(null);
  void rev;
  if (!hydrated) return <p className="px-4 py-6 text-data text-mute">Restoring account…</p>;
  const metrics = accountMetrics(positions, market.quotes, balance, leverage);
  const hasOpenTrades = positions.length > 0;
  const rows: [string, string][] = [
    ["Balance:", mt5Money(balance)],
    ["Equity:", mt5Money(metrics.equity)],
    ["Margin:", mt5Money(hasOpenTrades ? metrics.margin : balance)],
  ];
  if (hasOpenTrades) {
    rows.push(["Free margin:", mt5Money(metrics.free)]);
    rows.push([
      "Margin Level (%):",
      Number.isFinite(metrics.level) ? mt5Money(metrics.level) : "—",
    ]);
  }
  const sorted = [...positions].sort((a, b) => {
    if (!byProfit) return b.openTime - a.openTime;
    return floatingOf(b, market.quotes) - floatingOf(a, market.quotes);
  });
  const focused = focus == null ? null : (positions.find((pos) => pos.ticket === focus) ?? null);

  return (
    <div className="h-full overflow-auto scroll-thin bg-desk">
      <div className="border-b border-line px-4 py-3">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-end gap-2 py-px text-base font-bold text-ink">
            <span className="shrink-0">{label}</span>
            <span className="mb-1 h-px min-w-4 flex-1 border-b border-dotted border-[#e1e1e1]" />
            <span className="shrink-0 tabular-nums">{value}</span>
          </div>
        ))}
      </div>
      {sorted.length > 0 ? (
        <div className="flex h-10 items-center justify-between bg-raised px-4">
          <h2 className="text-base font-semibold text-ink">Positions</h2>
          <button
            type="button"
            className="flex size-11 items-center justify-center text-mute"
            aria-label="Position actions"
            onClick={() => setMore((open) => !open)}
          >
            <MoreHorizontal className="size-5" />
          </button>
        </div>
      ) : null}
      {more ? (
        <div className="border-b border-line bg-panel">
          <button
            type="button"
            className="h-11 w-full px-4 text-left text-data text-down"
            disabled={positions.length === 0}
            onClick={() => {
              closeAll("all");
              setMore(false);
            }}
          >
            Close all
          </button>
          <button
            type="button"
            className="h-11 w-full border-t border-line px-4 text-left text-data"
            disabled={positions.length === 0}
            onClick={() => {
              closeAll("profit");
              setMore(false);
            }}
          >
            Close profitable
          </button>
          <button
            type="button"
            className="h-11 w-full border-t border-line px-4 text-left text-data"
            disabled={positions.length === 0}
            onClick={() => {
              closeAll("loss");
              setMore(false);
            }}
          >
            Close losing
          </button>
        </div>
      ) : null}
      <ul>
        {sorted.map((pos) => {
          const spec = getSymbol(pos.symbol);
          const digits = spec?.digits ?? 2;
          const profit = floatingOf(pos, market.quotes);
          const now =
            pos.side === "buy" ? market.quotes[pos.symbol]?.bid : market.quotes[pos.symbol]?.ask;
          return (
            <li key={pos.ticket} className="border-b border-line">
              <button
                type="button"
                className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left"
                onClick={() => setFocus(pos.ticket)}
              >
                <span className="min-w-0">
                  <span className="block text-base font-semibold text-ink">
                    {pos.symbol},{" "}
                    <span className={pos.side === "buy" ? "text-accent" : "text-down"}>
                      {pos.side}
                    </span>{" "}
                    {pos.volume.toFixed(2)}
                  </span>
                  <span className="mt-1 block text-sm font-medium text-mute">
                    {mt5Grouped(pos.openPrice, digits)} →{" "}
                    {now == null ? "—" : mt5Grouped(now, digits)}
                  </span>
                </span>
                <span
                  className={`shrink-0 text-lg font-semibold tabular-nums ${profit >= 0 ? "text-accent" : "text-down"}`}
                >
                  {mt5Money(profit)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {orders.length > 0 ? (
        <>
          <div className="flex h-10 items-center bg-raised px-4">
            <h2 className="text-base font-semibold text-ink">Orders</h2>
          </div>
          <ul>
            {orders.map((order) => {
              const spec = getSymbol(order.symbol);
              return (
                <li key={order.ticket} className="border-b border-line">
                  <button
                    type="button"
                    className="w-full px-4 py-3 text-left"
                    onClick={() => openDialog({ type: "modify-order", ticket: order.ticket })}
                  >
                    <span className="block text-base font-medium">
                      {order.symbol},{" "}
                      <span className="text-accent">{ORDER_KIND_LABEL[order.kind]}</span>{" "}
                      {order.volume.toFixed(2)}
                    </span>
                    <span className="mt-1 block text-sm text-mute">
                      {spec ? mt5Grouped(order.price, spec.digits) : order.price}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="h-11 px-4 text-data text-down"
                    onClick={() => cancelOrder(order.ticket)}
                  >
                    Delete
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
      {focused ? (
        <div className="mt5-scrim fixed inset-0 z-30 flex items-end" onClick={() => setFocus(null)}>
          <div
            className="w-full border-t border-line bg-panel pb-safe"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="border-b border-line px-4 py-3 text-ui font-medium">
              {focused.symbol}, {focused.side} {focused.volume.toFixed(2)}
            </p>
            <button
              type="button"
              className="h-12 w-full px-4 text-left text-ui"
              onClick={() => {
                openDialog({ type: "modify-position", ticket: focused.ticket });
                setFocus(null);
              }}
            >
              Modify
            </button>
            <button
              type="button"
              className="h-12 w-full border-t border-line px-4 text-left text-ui text-down"
              onClick={() => {
                closePosition(focused.ticket);
                setFocus(null);
              }}
            >
              Close
            </button>
            <button
              type="button"
              className="h-12 w-full border-t border-line px-4 text-left text-ui text-mute"
              onClick={() => setFocus(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PhoneHistory({
  symbol,
  sort,
  period,
  report,
  onCloseReport,
}: {
  symbol: string | null;
  sort: "time" | "profit";
  period: HistPeriod;
  report: boolean;
  onCloseReport: () => void;
}) {
  const hydrated = useTerminal((s) => s.hydrated);
  const history = useTerminal((s) => s.history);
  const [tab, setTab] = useState<"positions" | "orders" | "deals">("positions");
  if (!hydrated) return <p className="px-4 py-6 text-data text-mute">Restoring account…</p>;
  const cutoff = HIST_SPAN[period] === 0 ? 0 : Date.now() - HIST_SPAN[period];
  const rows = history
    .filter((deal) => deal.closeTime >= cutoff && (symbol == null || deal.symbol === symbol))
    .sort((a, b) => (sort === "profit" ? b.profit - a.profit : b.closeTime - a.closeTime));
  const profit = rows.reduce((sum, deal) => sum + deal.profit, 0);
  const summary = [
    ["Profit:", profit],
    ["Deposit", 0],
    ["Swap:", 0],
    ["Commission:", 0],
    ["Balance:", profit],
  ] as const;
  const tabs = [
    ["positions", "POSITIONS"],
    ["orders", "ORDERS"],
    ["deals", "DEALS"],
  ] as const;
  const empty = tab === "orders" || rows.length === 0;
  return (
    <div className="flex h-full min-h-0 flex-col bg-desk">
      <div className="flex shrink-0">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`h-12 flex-1 text-tick tracking-wide ${tab === id ? "border-b-2 border-accent text-ink" : "text-mute"}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {empty ? (
        <EmptyHistory />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto scroll-thin">
          <div className="border-b border-line px-4 py-3">
            {summary.map(([label, value]) => (
              <div key={label} className="flex items-end gap-2 py-0.5 text-sm font-medium">
                <span className="shrink-0 text-ink">{label}</span>
                <span className="mb-1 h-px min-w-4 flex-1 border-b border-dotted border-faint" />
                <span className={`shrink-0 tabular-nums ${moneyTone(value)}`}>
                  {mt5Money(value)}
                </span>
              </div>
            ))}
          </div>
          <ul>
            {rows.map((deal, index) => {
              const digits = getSymbol(deal.symbol)?.digits ?? 2;
              return (
                <li
                  key={`${deal.ticket}-${deal.closeTime}-${index}`}
                  className="border-b border-line px-4 py-1.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 text-sm leading-5 text-ink">
                      <span className="font-semibold">{deal.symbol}</span>,{" "}
                      <span
                        className={`font-medium ${deal.side === "buy" ? "text-accent" : "text-down"}`}
                      >
                        {deal.side} {deal.volume.toFixed(2)}
                      </span>{" "}
                    </p>
                    <p className="shrink-0 text-xs leading-4 text-mute">
                      {mt5Stamp(deal.closeTime)}
                    </p>
                  </div>
                  <div className="mt-0.5 flex items-start justify-between gap-3">
                    <p className="text-sm font-medium leading-5 text-mute">
                      {mt5Grouped(deal.openPrice, digits)} → {mt5Grouped(deal.closePrice, digits)}
                    </p>
                    <p
                      className={`shrink-0 text-sm font-semibold leading-5 tabular-nums ${moneyTone(deal.profit)}`}
                    >
                      {mt5Money(deal.profit)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {report ? (
        <div className="mt5-scrim fixed inset-0 z-30 flex items-end" onClick={onCloseReport}>
          <div
            className="w-full border-t border-line bg-panel pb-safe"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="border-b border-line px-4 py-3 text-ui font-medium">Trade report</p>
            <p className="px-4 py-3 text-data text-ink">Deals {rows.length}</p>
            <p className={`px-4 pb-4 text-data ${moneyTone(profit)}`}>Profit {mt5Money(profit)}</p>
            <button
              type="button"
              className="h-12 w-full border-t border-line px-4 text-left text-ui text-mute"
              onClick={onCloseReport}
            >
              Close
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function EmptyHistory() {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-6 bg-white text-[#bcbec1]">
      <svg viewBox="0 0 256 256" className="size-32" aria-hidden="true">
        <path
          fill="#dedfe1"
          d="M47 25C53 9 68 0 85 0h86c17 0 32 9 38 25l41 112c4 11 6 22 6 33v64c0 12-10 22-22 22H22C10 256 0 246 0 234v-64c0-11 2-22 6-33L47 25Z"
        />
        <path
          fill="#fff"
          d="M58 34c4-12 13-18 26-18h88c13 0 22 6 26 18l29 83c3 8-2 13-10 13h-43c0 30-19 50-46 50s-46-20-46-50H42c-8 0-13-5-10-13l26-83Z"
        />
      </svg>
      <p className="text-base text-[#bcbec1]">Empty history</p>
    </div>
  );
}

function PhoneMessages() {
  const hydrated = useTerminal((s) => s.hydrated);
  const journal = useTerminal((s) => s.journal);
  if (!hydrated) return <p className="px-4 py-6 text-data text-mute">Restoring messages…</p>;
  if (journal.length === 0) return <p className="px-4 py-6 text-data text-mute">No messages.</p>;
  return (
    <ul className="h-full overflow-auto scroll-thin">
      {journal.map((entry, index) => (
        <li key={`${entry.time}-${index}`} className="border-b border-line px-4 py-3">
          <p className="text-tick text-faint">{formatStamp(entry.time)}</p>
          <p className={`mt-1 text-data ${entry.level === "error" ? "text-down" : "text-ink"}`}>
            {entry.text}
          </p>
        </li>
      ))}
    </ul>
  );
}

function PhoneMenu({
  onClose,
  onSelectPane,
}: {
  onClose: () => void;
  onSelectPane: (pane: MobilePane) => void;
}) {
  const openDialog = useTerminal((s) => s.openDialog);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const navigate = (pane: PhonePane) => {
    onClose();
    onSelectPane(pane);
  };
  const openOptions = () => {
    onClose();
    openDialog({ type: "options" });
  };
  const rows = [
    { label: "Trade", icon: TradeTrendIcon, onClick: () => navigate("trade") },
    { label: "News", icon: Newspaper },
    { label: "Mailbox", icon: Mail, badge: "7", onClick: () => navigate("messages") },
    { label: "Journal", icon: BookOpen, onClick: () => navigate("messages") },
    { label: "Settings", icon: Settings, onClick: openOptions },
    { label: "Economic calendar", icon: CalendarDays, badge: "Ads" },
    { label: "Traders Community", icon: Users },
    { label: "MQL5 Algo Trading", icon: Send },
    { label: "User guide", icon: CircleHelp },
    {
      label: "About",
      icon: Info,
      onClick: () => {
        onClose();
        openDialog({ type: "about" });
      },
    },
  ];

  return (
    <div className="mt5-menu-scrim fixed inset-0 z-30 flex" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Navigation menu"
        className="flex h-full w-[89%] max-w-[420px] flex-col bg-white text-[#171717] shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex h-[109px] shrink-0 items-start border-b border-phone-menu-divider pl-[34px] pt-[16px]">
          <img
            src="/fbs-menu-logo.png"
            alt="FBS"
            className="size-[34px] shrink-0"
          />
          <div className="ml-[26px] min-w-0">
            <p className="whitespace-nowrap text-[14px] font-normal leading-[18px] text-black">
              BRYANT GORDON
            </p>
            <p className="whitespace-nowrap text-[13px] leading-[17px] text-[#888]">
              110828098 - FBS-Real
            </p>
            <button
              type="button"
              className="mt-[16px] text-[14px] leading-[18px] text-[#2584cf]"
              onClick={openOptions}
            >
              Manage accounts
            </button>
          </div>
        </div>
        <nav aria-label="Account menu" className="min-h-0 flex-1 overflow-y-auto pt-[10px] pb-safe">
          {rows.map((row) => {
            const Icon = row.icon;
            const content = (
              <>
                <Icon className="size-[22px] shrink-0 text-phone-menu-icon" />
                <span className="whitespace-nowrap">{row.label}</span>
                {row.badge === "Ads" ? (
                  <span className="ml-2 rounded-full border border-[#3485c3] px-2 py-[2px] text-[11px] font-normal text-[#3485c3]">
                    Ads
                  </span>
                ) : row.badge ? (
                  <span className="ml-auto mr-0 flex size-[18px] items-center justify-center rounded-full bg-[#e25058] text-[11px] font-normal text-white">
                    {row.badge}
                  </span>
                ) : null}
              </>
            );
            const className =
              "flex h-[47px] w-full items-center gap-[26px] pl-[30px] pr-6 text-left text-[14px] font-semibold text-[#111]";
            return row.onClick ? (
              <button key={row.label} type="button" className={className} onClick={row.onClick}>
                {content}
              </button>
            ) : (
              <div key={row.label} className={className}>
                {content}
              </div>
            );
          })}
        </nav>
      </aside>
    </div>
  );
}
