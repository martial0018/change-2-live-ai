import {
  AlarmClockCheck,
  ArrowLeftRight,
  ArrowUp,
  Banknote,
  Bot,
  CalendarDays,
  Check,
  CircleEllipsis,
  ChartLine,
  ClipboardList,
  ChevronDown,
  ChevronRight,
  FileText,
  Headset,
  Info,
  Plus,
  Search,
  Server,
  Settings,
  Square,
  Star,
  Triangle,
  UserRound,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Dialogs } from "@/components/terminal/Dialogs";
import { MarketRuntime } from "@/components/terminal/MarketRuntime";
import { PositionsPage } from "@/components/terminal/PositionsPage";
import { market, hasUsableQuote } from "@/lib/terminal/engine";
import { formatMoney } from "@/lib/terminal/math";
import { getSymbol, SYMBOLS, type Category } from "@/lib/terminal/symbols";
import { useMarketRev, useTerminal } from "@/lib/terminal/store";
import { accountMetrics } from "@/lib/terminal/trading";
import type { PaperFundsDirection, PaperFundsTransaction } from "@/lib/terminal/types";

type Tab = "trade" | "positions" | "funds" | "more";
type Group = "popular" | "all" | "favorites" | Category;

type FundsActivity = {
  id?: string;
  title: string;
  detail?: string;
  amount: string;
  kind: "deposit" | "withdrawal" | "transfer";
  status?: "failed" | "complete";
  simulated?: boolean;
};

const FUNDS_HISTORY: { date: string; entries: FundsActivity[] }[] = [
  {
    date: "May 19, 2025",
    entries: [
      {
        title: "Deposit",
        detail: "Option 1 - Visa",
        amount: "+$1,000.00",
        kind: "deposit",
        status: "failed",
      },
      {
        title: "Withdrawal",
        detail: "USDT (TRC20)",
        amount: "-$237.76",
        kind: "withdrawal",
        status: "complete",
      },
    ],
  },
  {
    date: "May 17, 2025",
    entries: [
      {
        title: "Transfer from 4737",
        amount: "+$2.00",
        kind: "transfer",
        status: "complete",
      },
      {
        title: "Transfer from 7346",
        amount: "+$235.76",
        kind: "transfer",
        status: "complete",
      },
    ],
  },
  {
    date: "May 13, 2025",
    entries: [{ title: "Deposit", amount: "+$83.84", kind: "deposit" }],
  },
];

const POPULAR = [
  "XAUUSD",
  "BTCUSD",
  "EURUSD",
  "GBPUSD",
  "USDJPY",
  "NAS100",
  "USDCAD",
  "GBPJPY",
  "AUDUSD",
];
const GROUPS: { id: Group; label: string }[] = [
  { id: "popular", label: "Popular" },
  { id: "favorites", label: "Favorites" },
  { id: "all", label: "All markets" },
  { id: "forex", label: "Forex" },
  { id: "metals", label: "Metals" },
  { id: "indices", label: "Indices" },
  { id: "energy", label: "Energy" },
  { id: "crypto", label: "Crypto" },
];

const INITIAL_FAVORITES = [
  "XAUUSD",
  "BTCUSD",
  "EURUSD",
  "GBPUSD",
  "USDJPY",
  "NAS100",
  "GBPJPY",
  "AUDUSD",
];

export function FbsCompanion() {
  const rev = useMarketRev();
  const balance = useTerminal((state) => state.balance);
  const positions = useTerminal((state) => state.positions);
  const leverage = useTerminal((state) => state.leverage);
  const selectedSymbol = useTerminal((state) => state.symbol);
  const selectSymbol = useTerminal((state) => state.selectSymbol);
  const openDialog = useTerminal((state) => state.openDialog);
  const toast = useTerminal((state) => state.toast);
  const dismissToast = useTerminal((state) => state.dismissToast);
  const [tab, setTab] = useState<Tab>("trade");
  const [accountSummaryOpen, setAccountSummaryOpen] = useState(false);
  const [group, setGroup] = useState<Group>("popular");
  const [groupOpen, setGroupOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [favorites, setFavorites] = useState(INITIAL_FAVORITES);
  void rev;

  const metrics = accountMetrics(positions, market.quotes, balance, leverage);
  const feed = market.feedStatus;
  const groupLabel = GROUPS.find((item) => item.id === group)?.label ?? "Popular";
  const filteredSymbols = useMemo(() => {
    const needle = query.trim().toUpperCase();
    return SYMBOLS.filter((spec) => {
      if (group === "popular" && !POPULAR.includes(spec.id)) return false;
      if (group === "favorites" && !favorites.includes(spec.id)) return false;
      if (
        group !== "popular" &&
        group !== "favorites" &&
        group !== "all" &&
        spec.category !== group
      ) {
        return false;
      }
      return (
        !needle ||
        spec.id.includes(needle) ||
        (spec.id === "NAS100" && "US100".includes(needle)) ||
        spec.description.toUpperCase().includes(needle)
      );
    }).sort((left, right) => {
      if (group === "popular") return POPULAR.indexOf(left.id) - POPULAR.indexOf(right.id);
      return left.id.localeCompare(right.id);
    });
  }, [favorites, group, query]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => dismissToast(), 3400);
    return () => window.clearTimeout(timer);
  }, [toast, dismissToast]);

  const toggleFavorite = (symbol: string) => {
    setFavorites((current) =>
      current.includes(symbol) ? current.filter((item) => item !== symbol) : [...current, symbol],
    );
  };

  const openOrder = (symbol: string) => {
    selectSymbol(symbol);
    openDialog({ type: "order", symbol });
  };

  const openChart = () => {
    const symbol = positions[0]?.symbol ?? selectedSymbol;
    window.location.assign(`/?pane=chart&symbol=${encodeURIComponent(symbol)}`);
  };

  return (
    <div className="min-h-dvh bg-desk md:py-5">
      <div className="fbs-phone relative mx-auto flex h-dvh max-w-md flex-col overflow-hidden bg-desk text-ink shadow-xl md:rounded-xl">
        <MarketRuntime source="fbs" />
        <header
          className={`shrink-0 px-4 ${
            tab === "more"
              ? "hidden"
              : tab === "trade"
                ? accountSummaryOpen
                  ? "fbs-safe-top pb-0"
                  : "fbs-safe-top pb-3"
                : tab === "positions"
                  ? accountSummaryOpen
                    ? "fbs-safe-top pb-0"
                    : "fbs-safe-top pb-2.5"
                  : tab === "funds"
                    ? "pt-4 pb-3"
                    : "fbs-safe-top pb-2.5"
          }`}
        >
          {tab === "positions" ? (
            <>
              <div className="flex items-center justify-center gap-1.5 py-1">
                <span className="rounded-full bg-fbs-real-badge px-3 py-0.5 text-xs leading-4 text-white">
                  Real 40231984
                </span>
                <button
                  type="button"
                  aria-expanded={accountSummaryOpen}
                  aria-controls="fbs-account-summary"
                  aria-label={accountSummaryOpen ? "Hide account summary" : "Show account summary"}
                  className={`flex items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-xs leading-4 transition-colors ${
                    accountSummaryOpen ? "bg-raised" : "bg-panel"
                  }`}
                  onClick={() => setAccountSummaryOpen((open) => !open)}
                >
                  ${formatMoney(balance)}
                  <ChevronDown
                    className={`size-3 text-ink transition-transform ${
                      accountSummaryOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
              </div>
              {accountSummaryOpen ? <AccountSummary metrics={metrics} /> : null}
            </>
          ) : tab === "trade" ? (
            <>
              <div className="flex items-center justify-center gap-2">
                <span className="rounded-full bg-fbs-real-badge px-3 py-0.5 text-xs leading-4 text-white">
                  Real 40231984
                </span>
                <button
                  type="button"
                  aria-expanded={accountSummaryOpen}
                  aria-controls="fbs-account-summary"
                  aria-label={accountSummaryOpen ? "Hide account summary" : "Show account summary"}
                  className={`flex items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-xs leading-4 transition-colors ${
                    accountSummaryOpen ? "bg-raised" : "bg-panel"
                  }`}
                  onClick={() => setAccountSummaryOpen((open) => !open)}
                >
                  ${formatMoney(balance)}
                  <ChevronDown
                    className={`size-3 text-ink transition-transform ${
                      accountSummaryOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
              </div>
              {accountSummaryOpen ? <AccountSummary metrics={metrics} /> : null}
            </>
          ) : tab === "funds" ? (
            <div className="flex items-center justify-center">
              <span className="rounded-full bg-fbs-real-badge px-3 py-0.5 text-xs leading-4 text-white">
                Real 40231984
              </span>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="rounded-full bg-up px-3 py-1.5 text-xs font-medium text-on-up">
                    FBS · Paper
                  </span>
                  <span
                    className={`size-2 rounded-full ${feed.connected ? "bg-up" : "bg-down"}`}
                    title={feed.connected ? "Live quotes connected" : "Live quotes disconnected"}
                  />
                </div>
                <div className="flex shrink-0 items-center gap-1 rounded-full border border-line bg-raised px-3 py-1.5 text-sm">
                  USD {formatMoney(balance)}
                  <ChevronDown className="size-4 text-mute" />
                </div>
              </div>
              <div className="mt-5 grid grid-cols-4 divide-x divide-line">
                <Metric
                  label="Floating P&L"
                  value={formatMoney(metrics.floating)}
                  tone={metrics.floating}
                />
                <Metric label="Free margin" value={formatMoney(metrics.free)} />
                <Metric label="Equity" value={formatMoney(metrics.equity)} />
                <Metric label="Margin" value={formatMoney(metrics.margin)} />
              </div>
              <div
                className="mt-3 h-1 overflow-hidden rounded-full bg-raised"
                role="progressbar"
                aria-label="Used margin"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={
                  metrics.equity > 0
                    ? Math.min(100, Math.max(0, (metrics.margin / metrics.equity) * 100))
                    : 0
                }
              >
                <div
                  className="h-full rounded-full bg-up"
                  style={{
                    width: `${metrics.equity > 0 ? Math.min(100, Math.max(0, (metrics.margin / metrics.equity) * 100)) : 0}%`,
                  }}
                />
              </div>
            </>
          )}
        </header>

        <main
          className={`min-h-0 flex-1 ${
            tab === "positions" ? "overflow-hidden" : "overflow-y-auto"
          } ${tab === "trade" ? "fbs-trade-scroll" : tab === "funds" ? "fbs-funds-scroll" : ""}`}
        >
          {tab === "trade" ? (
            <TradeTab
              feedError={
                feed.connected ? null : (feed.error ?? "The live quotes service is disconnected.")
              }
              group={group}
              groupLabel={groupLabel}
              groupOpen={groupOpen}
              searchOpen={searchOpen}
              query={query}
              favorites={favorites}
              selectedSymbol={selectedSymbol}
              symbols={filteredSymbols}
              onGroupToggle={() => setGroupOpen((open) => !open)}
              onGroupSelect={(value) => {
                setGroup(value);
                setGroupOpen(false);
              }}
              onSearchToggle={() => {
                setSearchOpen((open) => !open);
                setQuery("");
              }}
              onQueryChange={setQuery}
              onToggleFavorite={toggleFavorite}
              onOpenAlert={() => openDialog({ type: "alert", symbol: selectedSymbol, price: 0 })}
              onOpenOrder={openOrder}
            />
          ) : null}
          {tab === "positions" ? (
            <PositionsPage onGoToTrade={() => setTab("trade")} onOpenChart={openChart} />
          ) : null}
          {tab === "funds" ? (
            <FundsTab balance={balance} hasOpenPositions={positions.length > 0} metrics={metrics} />
          ) : null}
          {tab === "more" ? (
            <MoreTab
              onOpenMeridian={() => window.location.assign("/")}
              onReset={() => openDialog({ type: "reset" })}
              onOptions={() => openDialog({ type: "options" })}
            />
          ) : null}
        </main>

        {toast ? (
          <div
            role="status"
            className="absolute bottom-20 left-1/2 z-20 max-w-sm -translate-x-1/2 rounded-full bg-ink px-4 py-3 text-center text-sm text-desk shadow-lg"
          >
            {toast}
          </div>
        ) : null}

        <nav
          aria-label="FBS companion sections"
          className="grid shrink-0 grid-cols-4 border-t border-line bg-panel pb-safe"
        >
          <NavButton active={tab === "trade"} label="Trade" onClick={() => setTab("trade")}>
            <span className="relative flex size-6 items-center justify-center">
              <Square className="size-6" />
              <ChartLine className="absolute size-4" />
            </span>
          </NavButton>
          <NavButton
            active={tab === "positions"}
            label="Positions"
            onClick={() => setTab("positions")}
          >
            <ClipboardList className="size-6" />
          </NavButton>
          <NavButton
            active={tab === "funds"}
            activeClassName="text-fbs-funds-action"
            label="Funds"
            onClick={() => setTab("funds")}
          >
            <Banknote className="size-6" />
          </NavButton>
          <NavButton active={tab === "more"} label="More" onClick={() => setTab("more")}>
            <CircleEllipsis className="size-6" />
          </NavButton>
        </nav>
        <Dialogs />
      </div>
    </div>
  );
}

function AccountSummary({ metrics }: { metrics: ReturnType<typeof accountMetrics> }) {
  const usedMarginPercent =
    metrics.equity > 0 ? Math.min(100, Math.max(0, (metrics.margin / metrics.equity) * 100)) : 0;

  return (
    <div id="fbs-account-summary" className="mt-4 grid min-h-11 grid-cols-4 divide-x divide-line">
      <Metric label="Floating P&L" value={formatAccountCurrency(metrics.floating)} />
      <Metric label="Free margin" value={formatAccountCurrency(metrics.free)} />
      <Metric label="Equity" value={formatAccountCurrency(metrics.equity)} />
      <div className="relative min-w-0 px-2 text-center last:pr-0">
        <p className="truncate text-xs text-mute">Margin</p>
        <p className="mt-1 truncate text-sm font-medium tabular-nums">
          {formatAccountCurrency(metrics.margin)}
        </p>
        <div
          className="absolute inset-x-2 bottom-0 h-1 overflow-hidden rounded-full bg-raised"
          role="progressbar"
          aria-label="Used margin"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={usedMarginPercent}
        >
          <div className="h-full rounded-full bg-up" style={{ width: `${usedMarginPercent}%` }} />
        </div>
      </div>
    </div>
  );
}

function TradeTab({
  feedError,
  group,
  groupLabel,
  groupOpen,
  searchOpen,
  query,
  favorites,
  selectedSymbol,
  symbols,
  onGroupToggle,
  onGroupSelect,
  onSearchToggle,
  onQueryChange,
  onToggleFavorite,
  onOpenAlert,
  onOpenOrder,
}: {
  feedError: string | null;
  group: Group;
  groupLabel: string;
  groupOpen: boolean;
  searchOpen: boolean;
  query: string;
  favorites: string[];
  selectedSymbol: string;
  symbols: typeof SYMBOLS;
  onGroupToggle: () => void;
  onGroupSelect: (group: Group) => void;
  onSearchToggle: () => void;
  onQueryChange: (value: string) => void;
  onToggleFavorite: (symbol: string) => void;
  onOpenAlert: () => void;
  onOpenOrder: (symbol: string) => void;
}) {
  return (
    <>
      <div className="sticky top-0 z-10 flex min-h-16 items-center gap-3 border-b border-line bg-desk px-4">
        <div className="relative min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={groupOpen}
            className="flex items-center gap-3 py-3 text-2xl font-normal"
            onClick={onGroupToggle}
          >
            {groupLabel}
            <ChevronDown
              className={`size-5 transition-transform ${groupOpen ? "rotate-180" : ""}`}
            />
          </button>
          {groupOpen ? (
            <div className="absolute left-0 top-full z-20 grid w-48 gap-1 rounded-xl border border-line bg-panel p-2 shadow-xl">
              {GROUPS.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={`h-10 rounded-lg px-3 text-left text-sm ${
                    group === item.id ? "bg-raised font-medium text-up" : "text-ink hover:bg-raised"
                  }`}
                  onClick={() => onGroupSelect(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          aria-label="Create price alert"
          className="flex size-11 items-center justify-center rounded-full text-up hover:bg-raised"
          onClick={onOpenAlert}
        >
          <AlarmClockCheck className="size-7" />
        </button>
        <button
          type="button"
          aria-label={searchOpen ? "Close symbol search" : "Search symbols"}
          className="flex size-11 items-center justify-center rounded-full text-up hover:bg-raised"
          onClick={onSearchToggle}
        >
          {searchOpen ? <X className="size-5" /> : <Search className="size-5" />}
        </button>
      </div>
      {searchOpen ? (
        <div className="px-4 pb-3">
          <label className="sr-only" htmlFor="fbs-symbol-search">
            Search instruments
          </label>
          <input
            id="fbs-symbol-search"
            autoFocus
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Search instruments"
            className="h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm outline-none focus:border-up"
          />
        </div>
      ) : null}
      {feedError ? (
        <p role="status" className="border-y border-line bg-raised px-4 py-2 text-xs text-mute">
          Live quotes unavailable: {feedError}
        </p>
      ) : null}
      <div>
        {symbols.map((spec) => (
          <QuoteRow
            key={spec.id}
            symbol={spec.id}
            displaySymbol={spec.id === "NAS100" ? "US100" : spec.id}
            selected={selectedSymbol === spec.id}
            favorite={favorites.includes(spec.id)}
            onToggleFavorite={() => onToggleFavorite(spec.id)}
            onOpenOrder={() => onOpenOrder(spec.id)}
          />
        ))}
        {symbols.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-mute">No instruments found.</p>
        ) : null}
      </div>
    </>
  );
}

function QuoteRow({
  symbol,
  displaySymbol,
  selected,
  favorite,
  onToggleFavorite,
  onOpenOrder,
}: {
  symbol: string;
  displaySymbol: string;
  selected: boolean;
  favorite: boolean;
  onToggleFavorite: () => void;
  onOpenOrder: () => void;
}) {
  const rev = useMarketRev();
  const spec = getSymbol(symbol);
  const quote = market.quotes[symbol];
  const bid = quote?.bid;
  const ask = quote?.ask;
  const usable = hasUsableQuote(symbol);
  const previousMid = useRef<number | null>(null);
  const [priceDirection, setPriceDirection] = useState<"up" | "down" | null>(null);
  const move =
    usable && quote
      ? (quote.dayChangePercent ??
        (market.feedStatus.source === "simulated" && market.sessionOpen[symbol] > 0
          ? ((quote.bid + quote.ask - 2 * market.sessionOpen[symbol]) /
              (2 * market.sessionOpen[symbol])) *
            100
          : null))
      : null;
  const movementClass =
    move == null ? "text-mute" : move < 0 ? "text-down" : move > 0 ? "text-up" : "text-mute";

  useEffect(() => {
    if (!usable || bid == null || ask == null) {
      previousMid.current = null;
      setPriceDirection(null);
      return;
    }

    const mid = (bid + ask) / 2;
    const previous = previousMid.current;
    previousMid.current = mid;
    if (previous != null && mid !== previous) {
      setPriceDirection(mid > previous ? "up" : "down");
    }
  }, [rev, ask, bid, usable]);

  return (
    <article
      className={`relative flex min-h-17 items-center gap-2 border-b border-line bg-panel py-2 pl-4 pr-4 ${
        selected ? "before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-up/40" : ""
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={`Open simulated ${displaySymbol} trade`}
            className="truncate text-left text-base"
            disabled={!usable}
            onClick={onOpenOrder}
          >
            {displaySymbol}
          </button>
          <button
            type="button"
            aria-label={
              favorite
                ? `Remove ${displaySymbol} from favorites`
                : `Add ${displaySymbol} to favorites`
            }
            aria-pressed={favorite}
            className="flex size-6 shrink-0 items-center justify-center text-faint"
            onClick={onToggleFavorite}
          >
            <Star className={`size-4 ${favorite ? "fill-current" : ""}`} />
          </button>
        </div>
        <div className={`mt-0.5 flex items-center gap-1 text-sm ${movementClass}`}>
          {move == null || move === 0 ? null : (
            <Triangle className={`size-3 fill-current ${move < 0 ? "rotate-180" : ""}`} />
          )}
          {move == null ? "—" : `${Math.abs(move).toFixed(2)}%`}
        </div>
      </div>
      <button
        type="button"
        className="fbs-quote-prices grid w-28 shrink-0 items-center gap-y-1 text-left text-base"
        aria-label={`Open ${displaySymbol} simulated trade ticket`}
        disabled={!usable}
        onClick={onOpenOrder}
      >
        <span>Sell</span>
        <span className={`font-medium tabular-nums ${priceClass(priceDirection)}`}>
          {usable && quote && spec ? formatQuotePrice(quote.bid, spec.digits) : "—"}
        </span>
        <span>Buy</span>
        <span className={`font-medium tabular-nums ${priceClass(priceDirection)}`}>
          {usable && quote && spec ? formatQuotePrice(quote.ask, spec.digits) : "—"}
        </span>
      </button>
      <button
        type="button"
        aria-label={`Open ${displaySymbol} simulated trade`}
        className="flex size-6 shrink-0 items-center justify-center text-mute"
        disabled={!usable}
        onClick={onOpenOrder}
      >
        <ChevronRight className="size-6" />
      </button>
    </article>
  );
}

function priceClass(direction: "up" | "down" | null): string {
  if (direction === "up") return "text-up";
  if (direction === "down") return "text-down";
  return "text-ink";
}

function formatQuotePrice(value: number, digits: number): string {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function FundsTab({
  balance,
  hasOpenPositions,
  metrics,
}: {
  balance: number;
  hasOpenPositions: boolean;
  metrics: ReturnType<typeof accountMetrics>;
}) {
  const [showEquityInfo, setShowEquityInfo] = useState(false);
  const [action, setAction] = useState<PaperFundsDirection | null>(null);
  const [amount, setAmount] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [expandedActivity, setExpandedActivity] = useState<string | null>(null);
  const paperFundsTransactions = useTerminal((state) => state.paperFundsTransactions);
  const transactPaperFunds = useTerminal((state) => state.transactPaperFunds);

  const beginAction = (direction: PaperFundsDirection) => {
    setAction(direction);
    setAmount("");
    setActionError(null);
  };

  const submitAction = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!action) return;
    if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) {
      setActionError("Enter a valid amount with up to 2 decimal places.");
      return;
    }

    const result = transactPaperFunds(action, Number(amount));
    if (!result.ok) {
      setActionError(result.error);
      return;
    }
    setAction(null);
    setAmount("");
    setActionError(null);
  };

  const history = [...groupPaperFundsTransactions(paperFundsTransactions), ...FUNDS_HISTORY];

  return (
    <section className="grid content-start gap-5 p-4">
      <div className="min-h-[137px] rounded-2xl bg-raised px-5 py-4">
        <div className="flex h-7 items-center justify-between">
          <p className="text-sm leading-5 text-mute">Equity</p>
          <button
            type="button"
            aria-label="About equity"
            aria-expanded={showEquityInfo}
            className="flex size-7 items-center justify-center text-faint"
            onClick={() => setShowEquityInfo((shown) => !shown)}
          >
            <Info className="size-5" />
          </button>
        </div>
        <p className="text-3xl font-normal leading-9 tabular-nums">
          ${formatMoney(metrics.equity)}
        </p>
        {showEquityInfo ? (
          <p className="mt-2 text-sm text-mute">Equity is your balance plus floating P&amp;L.</p>
        ) : null}
        <dl className="mt-1 grid gap-0 text-sm leading-[18px]">
          <FundsMetric label="Balance" value={`$${formatMoney(balance)}`} />
          {hasOpenPositions ? (
            <FundsMetric label="Margin" value={`$${formatMoney(metrics.margin)}`} />
          ) : null}
          <FundsMetric label="Free margin" value={`$${formatMoney(metrics.free)}`} />
          {hasOpenPositions ? (
            <>
              <FundsMetric
                label="Margin level"
                value={
                  metrics.margin > 0 && Number.isFinite(metrics.level)
                    ? `${Math.round(metrics.level).toLocaleString("en-US")}%`
                    : "—"
                }
              />
              <FundsMetric label="Floating P&L" value={formatCurrency(metrics.floating)} />
            </>
          ) : null}
        </dl>
      </div>
      <div className="grid h-[88px] grid-cols-2 rounded-2xl bg-fbs-funds-action px-8">
        <button
          type="button"
          className="flex flex-col items-center justify-center gap-2 text-sm leading-5 text-white"
          aria-label="Simulate a paper deposit"
          onClick={() => beginAction("deposit")}
        >
          <span className="flex size-[30px] items-center justify-center rounded-full bg-white text-black">
            <Plus className="size-5" />
          </span>
          Deposit
        </button>
        <button
          type="button"
          className="flex flex-col items-center justify-center gap-2 text-sm leading-5 text-white"
          aria-label="Simulate a paper withdrawal"
          onClick={() => beginAction("withdrawal")}
        >
          <span className="flex size-[30px] items-center justify-center rounded-full bg-white text-black">
            <ArrowUp className="size-5" />
          </span>
          Withdraw
        </button>
      </div>
      {action ? (
        <form
          className="grid gap-3 rounded-2xl bg-raised p-4"
          onSubmit={submitAction}
          aria-label={`Paper ${action}`}
        >
          <div>
            <h2 className="text-base font-medium">
              {action === "deposit" ? "Paper deposit" : "Paper withdrawal"}
            </h2>
            <p className="mt-1 text-sm text-mute">Simulation only. No real money is moved.</p>
          </div>
          <label className="grid gap-1 text-sm text-mute">
            Amount (USD)
            <input
              autoFocus
              type="number"
              min="0.01"
              max={
                action === "withdrawal" ? Math.max(0, Math.min(balance, metrics.free)) : undefined
              }
              step="0.01"
              inputMode="decimal"
              required
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value);
                setActionError(null);
              }}
              className="h-11 w-full rounded-lg border border-line bg-desk px-3 text-base tabular-nums text-ink outline-none focus:border-link"
            />
          </label>
          {action === "withdrawal" ? (
            <p className="text-xs text-mute">
              Available to withdraw: ${formatMoney(Math.max(0, Math.min(balance, metrics.free)))}
            </p>
          ) : null}
          {actionError ? (
            <p role="alert" className="text-sm text-down">
              {actionError}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              className="h-11 rounded-lg border border-line text-sm text-ink"
              onClick={() => {
                setAction(null);
                setActionError(null);
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-11 rounded-lg bg-fbs-funds-action text-sm font-medium text-white"
            >
              Confirm {action === "deposit" ? "deposit" : "withdrawal"}
            </button>
          </div>
        </form>
      ) : null}
      <div className="mt-5 space-y-4">
        {history.map((group) => (
          <section key={group.date}>
            <h2 className="text-base leading-6 text-fbs-funds-muted">{group.date}</h2>
            <ul>
              {group.entries.map((entry, index) => {
                const key = entry.id ?? `${group.date}-${entry.title}-${index}`;
                return (
                  <FundsActivityRow
                    key={key}
                    entry={entry}
                    date={group.date}
                    expanded={expandedActivity === key}
                    onToggle={() =>
                      setExpandedActivity((current) => (current === key ? null : key))
                    }
                  />
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}

function FundsActivityRow({
  entry,
  date,
  expanded,
  onToggle,
}: {
  entry: FundsActivity;
  date: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const Icon =
    entry.kind === "deposit" ? Plus : entry.kind === "withdrawal" ? ArrowUp : ArrowLeftRight;
  const StatusIcon = entry.status === "failed" ? X : Check;

  return (
    <li className="border-b border-line/60">
      <button
        type="button"
        className="flex min-h-16 w-full items-start gap-4 pt-1.5 text-left"
        aria-label={`${entry.title}, ${entry.amount}. ${expanded ? "Hide" : "View"} details`}
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <span className="relative flex size-8 shrink-0 items-center justify-center rounded-full bg-fbs-funds-icon text-white">
          <Icon className="size-5" />
          {entry.status ? (
            <span
              aria-label={
                entry.simulated ? "Simulated" : entry.status === "failed" ? "Failed" : "Successful"
              }
              className={`absolute -bottom-1 -right-1 flex size-[18px] items-center justify-center rounded-full ${
                entry.status === "failed" ? "bg-fbs-funds-error" : "bg-fbs-funds-success"
              }`}
            >
              <StatusIcon className="size-3" strokeWidth={3} />
            </span>
          ) : null}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-base leading-6">{entry.title}</p>
          {entry.detail ? (
            <p className="truncate text-sm leading-5 text-fbs-funds-muted">{entry.detail}</p>
          ) : null}
        </div>
        <p className="shrink-0 whitespace-nowrap text-base leading-6 tabular-nums">
          {entry.amount}
        </p>
      </button>
      {expanded ? (
        <div className="ml-12 grid gap-1 pb-3 text-sm text-fbs-funds-muted">
          <p>{date}</p>
          <p>
            Status:{" "}
            {entry.simulated ? "Simulated" : entry.status === "failed" ? "Failed" : "Successful"}
          </p>
          <p>{entry.detail ?? "Account activity"}</p>
        </div>
      ) : null}
    </li>
  );
}

function groupPaperFundsTransactions(transactions: PaperFundsTransaction[]) {
  const groups = new Map<string, FundsActivity[]>();
  for (const transaction of transactions) {
    const date = new Intl.DateTimeFormat("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
    }).format(transaction.createdAt);
    const entries = groups.get(date) ?? [];
    entries.push({
      id: transaction.id,
      title: transaction.direction === "deposit" ? "Deposit" : "Withdrawal",
      detail: "Paper account simulation",
      amount: formatCurrency(
        transaction.direction === "deposit" ? transaction.amount : -transaction.amount,
      ),
      kind: transaction.direction,
      status: "complete",
      simulated: true,
    });
    groups.set(date, entries);
  }
  return [...groups].map(([date, entries]) => ({ date, entries }));
}

function FundsMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="text-mute">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function formatCurrency(value: number): string {
  const sign = value < 0 ? "-$" : value > 0 ? "+$" : "$";
  return `${sign}${formatMoney(Math.abs(value))}`;
}

function formatAccountCurrency(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return `${value < 0 ? "-$" : "$"}${formatMoney(Math.abs(value))}`;
}

function MoreTab({
  onOpenMeridian,
  onReset,
  onOptions,
}: {
  onOpenMeridian: () => void;
  onReset: () => void;
  onOptions: () => void;
}) {
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <section className="fbs-more px-4 pb-4 pt-6">
      <div className="flex flex-col items-center text-center">
        <h1 className="text-3xl font-normal leading-9">BRYANT GORDON</h1>
        <p className="mt-1 text-base text-mute">bryant.gordon56@outlook.com</p>
        <span className="mt-3 rounded-lg bg-link/10 px-3 py-0.5 text-sm text-link">Verified</span>
      </div>

      <div className="mt-6 grid gap-2.5">
        <button
          type="button"
          className="flex min-h-16 items-center gap-3 rounded-2xl bg-link px-5 text-on-accent"
          onClick={() =>
            setNotice("Economic Calendar isn't connected in this paper-trading companion.")
          }
        >
          <span className="relative flex size-12 shrink-0 items-center justify-center rounded-full bg-on-accent/10">
            <CalendarDays className="size-8" />
            <Star className="absolute left-1/2 top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 fill-current" />
          </span>
          <span className="min-w-0 flex-1 text-left text-lg">Economic Calendar</span>
          <ChevronRight className="size-6 shrink-0 text-on-accent/70" />
        </button>

        <MoreOption
          icon={<Server className="size-8" />}
          title="Trading account"
          description="Basic settings and advanced features."
          tall
          onClick={onOptions}
        />
        <MoreOption
          icon={<UserRound className="size-8" />}
          title="Profile & Security"
          description="Personal data and access control."
          onClick={() =>
            setNotice("This paper profile is display-only; sign-in and security aren't connected.")
          }
        />
        <MoreOption
          icon={<Settings className="size-8" />}
          title="Settings"
          description="Interface customization options."
          onClick={onOptions}
        />
        <MoreOption
          icon={<Headset className="size-8" />}
          title="Live Chat"
          description="24/7 multilingual support."
          onClick={() => setNotice("Live chat isn't available in this paper-trading companion.")}
        />
        <MoreOption
          icon={<FileText className="size-8" />}
          title="Legal documents"
          onClick={() =>
            setNotice("Trades in Meridian and this companion are simulated and aren't sent to FBS.")
          }
        />
      </div>

      {notice ? (
        <p role="status" className="mt-3 rounded-xl bg-raised p-3 text-sm text-mute">
          {notice}
        </p>
      ) : null}
      <p className="mt-2.5 text-center text-xs text-faint">v. 2.36.1 (236010)</p>
      <details className="mt-10 border-t border-line pt-3">
        <summary className="cursor-pointer text-sm text-mute">Paper account tools</summary>
        <div className="mt-2 grid gap-2">
          <button
            type="button"
            className="min-h-11 rounded-xl border border-line px-4 text-left text-sm"
            onClick={onOpenMeridian}
          >
            Open Meridian Terminal
          </button>
          <button
            type="button"
            className="flex min-h-11 items-center gap-2 rounded-xl border border-line px-4 text-left text-sm"
            onClick={() => window.location.assign("/vantex")}
          >
            <Bot className="size-4 text-up" aria-hidden="true" />
            Open Vantex AI Bot
          </button>
          <button
            type="button"
            className="min-h-11 rounded-xl border border-line px-4 text-left text-sm text-down"
            onClick={onReset}
          >
            Reset paper account
          </button>
        </div>
      </details>
    </section>
  );
}

function MoreOption({
  icon,
  title,
  description,
  tall = false,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  tall?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`flex w-full items-center gap-2 rounded-2xl bg-raised px-5 text-left ${
        tall ? "min-h-25" : "min-h-21"
      }`}
      onClick={onClick}
    >
      <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-up/10 text-up">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xl leading-6">{title}</span>
        {description ? (
          <span className="mt-1 block text-sm leading-5 text-mute">{description}</span>
        ) : null}
      </span>
      <ChevronRight className="size-6 shrink-0 text-mute" />
    </button>
  );
}

function Metric({ label, value, tone }: { label: string; value: string; tone?: number }) {
  const color = tone == null ? "text-ink" : tone < 0 ? "text-down" : "text-up";
  return (
    <div className="min-w-0 px-2 text-center first:pl-0 last:pr-0">
      <p className="truncate text-xs text-mute">{label}</p>
      <p className={`mt-1 truncate text-sm font-medium tabular-nums ${color}`}>{value}</p>
    </div>
  );
}

function NavButton({
  active,
  activeClassName = "text-up",
  label,
  badge,
  onClick,
  children,
}: {
  active: boolean;
  activeClassName?: string;
  label: string;
  badge?: number;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      className={`relative flex min-h-16 flex-col items-center justify-center gap-1 px-2 text-sm ${
        active ? activeClassName : "text-mute"
      }`}
      onClick={onClick}
    >
      {children}
      <span>{label}</span>
      {badge ? (
        <span className="absolute right-5 top-2 flex min-w-4 items-center justify-center rounded-full bg-up px-1 text-tick text-on-up">
          {badge}
        </span>
      ) : null}
    </button>
  );
}
