import {
  AlarmClockCheck,
  ArrowLeftRight,
  ArrowUp,
  Banknote,
  Bot,
  CalendarDays,
  Check,
  CircleDollarSign,
  CircleEllipsis,
  ChartLine,
  ClipboardList,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Headset,
  Info,
  Plus,
  Search,
  Server,
  Settings,
  SmartphoneNfc,
  Square,
  Star,
  Triangle,
  UserRound,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Dialogs } from "@/components/terminal/Dialogs";
import { MarketRuntime } from "@/components/terminal/MarketRuntime";
import { PositionsPage } from "@/components/terminal/PositionsPage";
import { FBS_DEMO_ACCOUNT_NUMBER } from "@/lib/terminal/demo-account";
import { market, hasUsableQuote } from "@/lib/terminal/engine";
import { formatMoney } from "@/lib/terminal/math";
import { cleanLegacyDisplayCopy } from "@/lib/terminal/display-copy";
import {
  getPaperWithdrawalStatus,
  PAPER_WITHDRAWAL_PROCESSING_MS,
} from "@/lib/terminal/paper-funds";
import { getSymbol, SYMBOLS, type Category } from "@/lib/terminal/symbols";
import { useMarketRev, useTerminal } from "@/lib/terminal/store";
import { accountMetrics } from "@/lib/terminal/trading";
import type { PaperFundsTransaction } from "@/lib/terminal/types";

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
  createdAt?: number;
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

type DepositMethod = {
  title: string;
  mark: string;
  commission: string;
  limit: string;
};

type WithdrawalMethod = DepositMethod & {
  averageTime: string;
  quickAccess?: boolean;
  cryptoAsset?: CryptoWithdrawalAsset;
};

type CryptoWithdrawalAsset = "USDT" | "USDC" | "BTC" | "BNB" | "ETH" | "LTC";
type CryptoWithdrawalMethod = WithdrawalMethod & { cryptoAsset: CryptoWithdrawalAsset };

const DEPOSIT_METHODS: DepositMethod[] = [
  {
    title: "Mobile Money",
    mark: "Mobile Money",
    commission: "0%",
    limit: "From 800 to 250000 KES",
  },
  { title: "USDT (TRC20)", mark: "TRC20", commission: "Network fee only", limit: "From 5 USD" },
  { title: "USDT (BEP20)", mark: "BEP20", commission: "Network fee only", limit: "From 5 USD" },
  { title: "USDT (ERC20)", mark: "ERC20", commission: "Network fee only", limit: "From 5 USD" },
  { title: "Skrill", mark: "Skrill", commission: "0%", limit: "From 12 to 500000 USD" },
  { title: "Bitcoin", mark: "bitcoin", commission: "Network fee only", limit: "From 5 USD" },
  { title: "USDC (BEP20)", mark: "BEP-20", commission: "Network fee only", limit: "From 5 USD" },
  { title: "Binance Coin", mark: "BNB", commission: "Network fee only", limit: "From 5 USD" },
  { title: "USDC (POLYGON)", mark: "POLYGON", commission: "Network fee only", limit: "From 5 USD" },
  { title: "Ethereum", mark: "ethereum", commission: "Network fee only", limit: "From 5 USD" },
  { title: "Litecoin", mark: "L", commission: "Network fee only", limit: "From 5 USD" },
  { title: "USDC (ERC20)", mark: "ERC20", commission: "Network fee only", limit: "From 5 USD" },
];

const USDT_TRC20_DEPOSIT_ADDRESS = "TFWkhA7g4hgnpYR1qmqvEFAzYSYYY2zRmY";

const WITHDRAWAL_METHODS: WithdrawalMethod[] = [
  {
    title: "USDT (TRC20)",
    mark: "TRC20",
    commission: "0%",
    averageTime: "15–20 min (max 48h)",
    limit: "From 5 EUR",
    quickAccess: true,
    cryptoAsset: "USDT",
  },
  {
    title: "M-PESA",
    mark: "M-PESA",
    commission: "0%",
    averageTime: "15–20 min (max 48h)",
    limit: "From 150 to 85000 KES",
  },
  {
    title: "USDT (BEP20)",
    mark: "BEP20",
    commission: "0%",
    averageTime: "15–20 min (max 48h)",
    limit: "From 5 EUR",
    cryptoAsset: "USDT",
  },
  {
    title: "USDT (ERC20)",
    mark: "ERC20",
    commission: "0%",
    averageTime: "15–20 min (max 48h)",
    limit: "From 5 EUR",
    cryptoAsset: "USDT",
  },
  {
    title: "Skrill",
    mark: "Skrill",
    commission: "0%",
    averageTime: "15–20 min (max 48h)",
    limit: "From 10 to 50000 USD",
  },
  {
    title: "Bitcoin",
    mark: "bitcoin",
    commission: "0%",
    averageTime: "15–20 min (max 48h)",
    limit: "From 5 EUR",
    cryptoAsset: "BTC",
  },
  {
    title: "USDC (BEP20)",
    mark: "BEP-20",
    commission: "0%",
    averageTime: "15–20 min (max 48h)",
    limit: "From 5 EUR",
    cryptoAsset: "USDC",
  },
  {
    title: "Airtel Money",
    mark: "airtel",
    commission: "0%",
    averageTime: "15–20 min (max 48h)",
    limit: "From 150 to 85000 KES",
  },
  {
    title: "Binance Coin",
    mark: "BNB",
    commission: "0%",
    averageTime: "15–20 min (max 48h)",
    limit: "From 5 EUR",
    cryptoAsset: "BNB",
  },
  {
    title: "USDC (POLYGON)",
    mark: "POLYGON",
    commission: "0%",
    averageTime: "15–20 min (max 48h)",
    limit: "From 5 EUR",
    cryptoAsset: "USDC",
  },
  {
    title: "Ethereum",
    mark: "ethereum",
    commission: "0%",
    averageTime: "15–20 min (max 48h)",
    limit: "From 5 EUR",
    cryptoAsset: "ETH",
  },
  {
    title: "Litecoin",
    mark: "L",
    commission: "0%",
    averageTime: "15–20 min (max 48h)",
    limit: "From 5 EUR",
    cryptoAsset: "LTC",
  },
  {
    title: "NETELLER",
    mark: "NETELLER",
    commission: "0%",
    averageTime: "5–7 min (max 48h)",
    limit: "From 4 to 25000 USD",
  },
  {
    title: "Option 6 - Visa",
    mark: "VISA",
    commission: "0%",
    averageTime: "15–20 min (max 48h)",
    limit: "From 2 to 4000 EUR",
  },
  {
    title: "USDC (ERC20)",
    mark: "ERC20",
    commission: "0%",
    averageTime: "15–20 min (max 48h)",
    limit: "From 5 EUR",
    cryptoAsset: "USDC",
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

function isCryptoWithdrawalMethod(method: WithdrawalMethod): method is CryptoWithdrawalMethod {
  return method.cryptoAsset !== undefined;
}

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
  const hydrated = useTerminal((state) => state.hydrated);
  const balance = useTerminal((state) => state.balance);
  const positions = useTerminal((state) => state.positions);
  const leverage = useTerminal((state) => state.leverage);
  const selectedSymbol = useTerminal((state) => state.symbol);
  const selectSymbol = useTerminal((state) => state.selectSymbol);
  const openDialog = useTerminal((state) => state.openDialog);
  const toast = useTerminal((state) => state.toast);
  const dismissToast = useTerminal((state) => state.dismissToast);
  const [tab, setTab] = useState<Tab>("trade");
  const [depositMethodsOpen, setDepositMethodsOpen] = useState(false);
  const [withdrawalMethodsOpen, setWithdrawalMethodsOpen] = useState(false);
  const [selectedDepositMethod, setSelectedDepositMethod] = useState<DepositMethod | null>(null);
  const [depositPaymentDetailsOpen, setDepositPaymentDetailsOpen] = useState(false);
  const [selectedWithdrawalMethod, setSelectedWithdrawalMethod] =
    useState<CryptoWithdrawalMethod | null>(null);
  const [accountSummaryOpen, setAccountSummaryOpen] = useState(false);
  const [group, setGroup] = useState<Group>("popular");
  const [groupOpen, setGroupOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [favorites, setFavorites] = useState(INITIAL_FAVORITES);
  void rev;

  const metrics = accountMetrics(positions, market.quotes, balance, leverage);
  const feed = market.feedStatus;
  const fundsMethodsOpen = depositMethodsOpen || withdrawalMethodsOpen;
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
        <FbsInitialLoader ready={hydrated} />
        <header
          className={`shrink-0 px-4 ${
            fundsMethodsOpen
              ? "hidden"
              : tab === "more"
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
                  Real {FBS_DEMO_ACCOUNT_NUMBER}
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
                  Real {FBS_DEMO_ACCOUNT_NUMBER}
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
                Real {FBS_DEMO_ACCOUNT_NUMBER}
              </span>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="rounded-full bg-up px-3 py-1.5 text-xs font-medium text-on-up">
                    FBS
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

        {fundsMethodsOpen ? (
          <header className="relative flex h-14 shrink-0 items-center justify-between border-b border-[#e6e6e6] bg-white px-4 text-[#202124]">
            <button
              type="button"
              aria-label={
                depositMethodsOpen && depositPaymentDetailsOpen
                  ? "Back to deposit details"
                  : depositMethodsOpen && selectedDepositMethod
                    ? "Back to deposit methods"
                    : withdrawalMethodsOpen && selectedWithdrawalMethod
                      ? "Back to withdrawal methods"
                      : "Back to funds"
              }
              className="flex size-10 items-center justify-center"
              onClick={() => {
                if (depositMethodsOpen && depositPaymentDetailsOpen) {
                  setDepositPaymentDetailsOpen(false);
                  return;
                }
                if (depositMethodsOpen && selectedDepositMethod) {
                  setSelectedDepositMethod(null);
                  return;
                }
                if (withdrawalMethodsOpen && selectedWithdrawalMethod) {
                  setSelectedWithdrawalMethod(null);
                  return;
                }
                setDepositMethodsOpen(false);
                setWithdrawalMethodsOpen(false);
              }}
            >
              <ChevronLeft className="size-6" />
            </button>
            <h1 className="absolute left-1/2 -translate-x-1/2 text-base font-medium">
              {withdrawalMethodsOpen ? "Withdrawal" : "Deposit"}
            </h1>
            <button
              type="button"
              aria-label={withdrawalMethodsOpen ? "Close withdrawal" : "Close deposit"}
              className="flex size-10 items-center justify-center"
              onClick={() => {
                setDepositPaymentDetailsOpen(false);
                setSelectedDepositMethod(null);
                setSelectedWithdrawalMethod(null);
                setDepositMethodsOpen(false);
                setWithdrawalMethodsOpen(false);
              }}
            >
              <X className="size-6" />
            </button>
          </header>
        ) : null}

        <main
          className={`min-h-0 flex-1 ${
            fundsMethodsOpen
              ? "overflow-y-auto bg-white"
              : `${tab === "positions" ? "overflow-hidden" : "overflow-y-auto"} ${
                  tab === "trade" ? "fbs-trade-scroll" : tab === "funds" ? "fbs-funds-scroll" : ""
                }`
          }`}
        >
          {depositMethodsOpen ? (
            selectedDepositMethod ? (
              depositPaymentDetailsOpen ? (
                <DepositPaymentDetailsScreen
                  method={selectedDepositMethod}
                  onComplete={() => {
                    setDepositPaymentDetailsOpen(false);
                    setSelectedDepositMethod(null);
                    setDepositMethodsOpen(false);
                    setTab("funds");
                  }}
                />
              ) : (
                <DepositDetailScreen
                  method={selectedDepositMethod}
                  onGetPaymentDetails={() => setDepositPaymentDetailsOpen(true)}
                />
              )
            ) : (
              <DepositMethodsScreen onSelectMethod={setSelectedDepositMethod} />
            )
          ) : null}
          {withdrawalMethodsOpen ? (
            selectedWithdrawalMethod ? (
              <WithdrawalDetailScreen
                method={selectedWithdrawalMethod}
                onComplete={() => {
                  setSelectedWithdrawalMethod(null);
                  setWithdrawalMethodsOpen(false);
                }}
              />
            ) : (
              <WithdrawalMethodsScreen onSelectMethod={setSelectedWithdrawalMethod} />
            )
          ) : null}
          {!fundsMethodsOpen && tab === "trade" ? (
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
          {!fundsMethodsOpen && tab === "positions" ? (
            <PositionsPage onGoToTrade={() => setTab("trade")} onOpenChart={openChart} />
          ) : null}
          {!fundsMethodsOpen && tab === "funds" ? (
            <FundsTab
              balance={balance}
              hasOpenPositions={positions.length > 0}
              metrics={metrics}
              onOpenDeposit={() => {
                setSelectedDepositMethod(null);
                setDepositPaymentDetailsOpen(false);
                setDepositMethodsOpen(true);
              }}
              onOpenWithdrawal={() => {
                setSelectedWithdrawalMethod(null);
                setWithdrawalMethodsOpen(true);
              }}
            />
          ) : null}
          {!fundsMethodsOpen && tab === "more" ? (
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

        {!fundsMethodsOpen ? (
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
        ) : null}
        <Dialogs />
      </div>
    </div>
  );
}

function FbsInitialLoader({ ready }: { ready: boolean }) {
  const [stageTwo, setStageTwo] = useState(false);
  const [fading, setFading] = useState(false);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setStageTwo(true), 4750);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!stageTwo || !ready) return;
    const timer = window.setTimeout(() => setFading(true), 300);
    return () => window.clearTimeout(timer);
  }, [ready, stageTwo]);

  useEffect(() => {
    if (!fading) return;
    const timer = window.setTimeout(() => setVisible(false), 280);
    return () => window.clearTimeout(timer);
  }, [fading]);

  if (!visible) return null;

  return (
    <section
      aria-live="polite"
      className={`fbs-loading-layer ${stageTwo ? "fbs-loading-layer-stage-two" : ""} ${
        fading ? "fbs-loading-layer-fading" : ""
      }`}
    >
      <div className="fbs-loading-content">
        <div className={`fbs-loading-text ${stageTwo ? "hidden" : ""}`}>
          <h1 className="fbs-loading-title">Processing trading accounts</h1>
          <p className="fbs-loading-subtitle">This may take a couple minutes.</p>
        </div>
        <div className="fbs-pulse-loader" role="status" aria-label="Processing trading accounts" />
      </div>
    </section>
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
            aria-label={`Open ${displaySymbol} trade`}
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
        aria-label={`Open ${displaySymbol} trade ticket`}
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
        aria-label={`Open ${displaySymbol} trade`}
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
  onOpenDeposit,
  onOpenWithdrawal,
}: {
  balance: number;
  hasOpenPositions: boolean;
  metrics: ReturnType<typeof accountMetrics>;
  onOpenDeposit: () => void;
  onOpenWithdrawal: () => void;
}) {
  const [showEquityInfo, setShowEquityInfo] = useState(false);
  const [expandedActivity, setExpandedActivity] = useState<string | null>(null);
  const paperFundsTransactions = useTerminal((state) => state.paperFundsTransactions);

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
          aria-label="Open deposit methods"
          onClick={onOpenDeposit}
        >
          <span className="flex size-[30px] items-center justify-center rounded-full bg-white text-black">
            <Plus className="size-5" />
          </span>
          Deposit
        </button>
        <button
          type="button"
          className="flex flex-col items-center justify-center gap-2 text-sm leading-5 text-white"
          aria-label="Open withdrawal methods"
          onClick={onOpenWithdrawal}
        >
          <span className="flex size-[30px] items-center justify-center rounded-full bg-white text-black">
            <ArrowUp className="size-5" />
          </span>
          Withdraw
        </button>
      </div>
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

function DepositMethodsScreen({
  onSelectMethod,
}: {
  onSelectMethod: (method: DepositMethod) => void;
}) {
  const [search, setSearch] = useState("");
  const filteredMethods = DEPOSIT_METHODS.filter((method) =>
    `${method.title} ${method.mark}`.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <section className="grid content-start gap-3 px-4 pb-6 pt-3 text-[#555]">
      <FundsMethodsAccountCard />
      <FundsMethodsSearch label="Search deposit methods" value={search} onChange={setSearch} />

      {filteredMethods.length ? (
        <div className="grid gap-2.5">
          {filteredMethods.map((method) => (
            <DepositMethodCard
              key={method.title}
              method={method}
              onSelect={method.title === "USDT (TRC20)" ? () => onSelectMethod(method) : undefined}
            />
          ))}
        </div>
      ) : (
        <p role="status" className="py-8 text-center text-sm text-[#666]">
          No deposit methods match “{search}”.
        </p>
      )}

      <p className="border-t border-[#d4d4d4] pt-4 text-sm leading-5 text-[#666]">
        Account preview only. No real deposits or payments are processed.
      </p>
    </section>
  );
}

function DepositMethodCard({ method, onSelect }: { method: DepositMethod; onSelect?: () => void }) {
  const content = (
    <article className="min-h-[170px] rounded-2xl border border-[#d4d4d4] bg-white px-5 py-5">
      <div className="mb-4 flex min-h-7 items-start justify-between gap-3">
        <h2 className="text-lg font-bold leading-6 text-[#555]">{method.title}</h2>
        <div className="inline-flex items-center gap-1">
          <FundsMethodMark method={method} />
          {onSelect ? <ChevronRight className="size-5 shrink-0 text-[#222]" /> : null}
        </div>
      </div>
      <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px] leading-[18px]">
        <dt>Commission</dt>
        <dd>{method.commission}</dd>
        <dt>Average time</dt>
        <dd>Instantly</dd>
        <dt>Payment system limit</dt>
        <dd>{method.limit}</dd>
      </dl>
    </article>
  );

  return onSelect ? (
    <button
      type="button"
      aria-label={`Open ${method.title} deposit details`}
      className="block w-full text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2871d9]"
      onClick={onSelect}
    >
      {content}
    </button>
  ) : (
    content
  );
}

function DepositDetailScreen({
  method,
  onGetPaymentDetails,
}: {
  method: DepositMethod;
  onGetPaymentDetails: () => void;
}) {
  const [minimumDetailsOpen, setMinimumDetailsOpen] = useState(false);

  return (
    <section className="grid content-start gap-3 px-4 pb-6 pt-3 text-[#555]">
      <div className="mb-2 flex items-center gap-2 text-[#202124]">
        <h2 className="text-xl font-bold leading-7">{method.title}</h2>
        <Info className="size-5 shrink-0" aria-label={`About ${method.title}`} />
      </div>

      <FundsMethodsAccountCard />

      <div className="flex items-start gap-4 rounded-2xl bg-[#fff0d6] px-4 py-4 text-[#684214]">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border-[3px] border-current text-lg font-bold leading-none">
          !
        </span>
        <p className="text-[15px] leading-[21px]">
          The minimum deposit amount is 5 USD. If you deposit less than the minimum amount, your
          funds will be lost.
        </p>
      </div>

      <div className="flex items-start gap-4 rounded-2xl bg-[#fff0d6] px-4 py-4 text-[#684214]">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border-[3px] border-current text-lg font-bold leading-none">
          !
        </span>
        <p className="text-[15px] leading-[21px]">
          Due to sanctions and compliance requirements, deposits and withdrawals made with HTX,
          xRocket, MEXC, and other sanctioned wallets may be blocked by third-party payment
          providers, and funds may be lost. Please use a different wallet or payment method.
        </p>
      </div>

      <div className="overflow-hidden rounded-2xl bg-[#f3f3f3]">
        <button
          type="button"
          aria-expanded={minimumDetailsOpen}
          className="flex min-h-14 w-full items-center justify-between gap-3 px-4 text-left text-sm text-[#222]"
          onClick={() => setMinimumDetailsOpen((open) => !open)}
        >
          You can deposit from 5.01 USDT.
          <ChevronDown
            className={`size-6 shrink-0 transition-transform ${minimumDetailsOpen ? "rotate-180" : ""}`}
          />
        </button>
        {minimumDetailsOpen ? (
          <p className="px-4 pb-4 text-sm leading-5 text-[#666]">
            This account preview does not accept deposits or provide payment details.
          </p>
        ) : null}
      </div>

      <button
        type="button"
        className="min-h-16 w-full rounded-2xl bg-[#258f4f] px-4 text-base font-medium text-white transition-colors hover:bg-[#207c45] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#258f4f]"
        onClick={onGetPaymentDetails}
      >
        Get payment details
      </button>
    </section>
  );
}

function DepositPaymentDetailsScreen({
  method,
  onComplete,
}: {
  method: DepositMethod;
  onComplete: () => void;
}) {
  const transactPaperFunds = useTerminal((state) => state.transactPaperFunds);
  const [amount, setAmount] = useState("");
  const [notice, setNotice] = useState("");

  return (
    <section className="grid content-start gap-4 px-4 pb-6 pt-3 text-[#555]">
      <div className="mb-1 flex items-center gap-2 text-[#202124]">
        <h2 className="text-xl font-bold leading-7">{method.title}</h2>
        <Info className="size-5 shrink-0" aria-label={`About ${method.title}`} />
      </div>

      <div className="flex items-start gap-4 rounded-2xl bg-[#fff0d6] px-4 py-4 text-[#684214]">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border-[3px] border-current text-lg font-bold leading-none">
          !
        </span>
        <p className="text-[15px] leading-[21px]">
          The minimum deposit amount is 5 USD. If you deposit less than the minimum amount, your
          funds will be lost.
        </p>
      </div>

      <div className="flex items-start gap-4 rounded-2xl bg-[#fff0d6] px-4 py-4 text-[#684214]">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border-[3px] border-current text-lg font-bold leading-none">
          !
        </span>
        <p className="text-[15px] leading-[21px]">
          Deposit only in USDT using the TRC20 protocol. Transactions via other cryptocurrencies and
          protocols will not be received, resulting in a loss of funds.
        </p>
      </div>

      <div className="pt-2">
        <h3 className="text-lg leading-6 text-[#222]">
          Copy the address of your {method.title} wallet in FBS
        </h3>
        <p className="mt-2 text-sm leading-[21px] text-[#444]">
          Deposit USDT on the TRC20 network only. Verify the address and network before sending.
          This preview does not process or confirm real deposits.
        </p>
      </div>

      <div className="flex min-h-14 items-center gap-3 rounded-2xl bg-[#f3f3f3] px-4 py-3">
        <span
          title={USDT_TRC20_DEPOSIT_ADDRESS}
          className="min-w-0 flex-1 truncate font-mono text-sm text-[#555]"
        >
          {USDT_TRC20_DEPOSIT_ADDRESS}
        </span>
        <button
          type="button"
          className="min-w-20 rounded-full bg-[#dce9fb] px-4 py-2 text-sm font-medium text-[#233650]"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(USDT_TRC20_DEPOSIT_ADDRESS);
              setNotice("Deposit address copied.");
            } catch {
              setNotice("Clipboard access is unavailable. Select and copy the address manually.");
            }
          }}
        >
          COPY
        </button>
      </div>

      <h3 className="pt-1 text-lg leading-6 text-[#222]">Or use QR code</h3>
      <div className="flex min-h-[192px] items-center justify-center rounded-2xl border-2 border-[#d4d4d4] bg-white p-5">
        <QRCodeSVG
          value={USDT_TRC20_DEPOSIT_ADDRESS}
          size={160}
          level="M"
          marginSize={4}
          bgColor="#ffffff"
          fgColor="#111111"
          title="QR code for the displayed USDT TRC20 deposit address"
        />
      </div>
      <p className="-mt-2 text-center text-xs text-[#666]">
        This QR code encodes the address above for USDT on TRC20 only. This preview does not process
        or confirm real deposits.
      </p>

      <label className="grid gap-2 text-sm text-[#444]">
        Deposit amount (USD)
        <input
          type="number"
          inputMode="decimal"
          min="0.01"
          step="0.01"
          aria-label="Deposit amount in USD"
          placeholder="Deposit amount"
          value={amount}
          onChange={(event) => {
            setAmount(event.currentTarget.value);
            setNotice("");
          }}
          className="h-16 w-full rounded-2xl border border-[#d4d4d4] bg-white px-4 text-base text-[#333] outline-none placeholder:text-[#777] focus:border-[#777]"
        />
      </label>

      <button
        type="button"
        className="min-h-16 w-full rounded-2xl bg-[#258f4f] px-4 text-base font-medium text-white transition-colors hover:bg-[#207c45] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#258f4f]"
        onClick={() => {
          const result = transactPaperFunds("deposit", Number(amount), method.title);
          if (!result.ok) {
            setNotice(result.error);
            return;
          }
          onComplete();
        }}
      >
        Add funds
      </button>
      {notice ? (
        <p role="status" className="text-center text-sm text-[#666]">
          {notice}
        </p>
      ) : null}
    </section>
  );
}

function WithdrawalMethodsScreen({
  onSelectMethod,
}: {
  onSelectMethod: (method: CryptoWithdrawalMethod) => void;
}) {
  const [search, setSearch] = useState("");
  const [readBeforeOpen, setReadBeforeOpen] = useState(false);
  const [quickAccessNotice, setQuickAccessNotice] = useState(false);
  const filteredMethods = WITHDRAWAL_METHODS.filter((method) =>
    `${method.title} ${method.mark}`.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <section className="grid content-start gap-3 px-4 pb-6 pt-3 text-[#555]">
      <FundsMethodsAccountCard />
      <FundsMethodsSearch label="Search withdrawal methods" value={search} onChange={setSearch} />

      <div className="overflow-hidden rounded-2xl bg-[#f3f3f3]">
        <button
          type="button"
          aria-expanded={readBeforeOpen}
          className="flex min-h-12 w-full items-center justify-between px-4 text-left text-sm text-[#444]"
          onClick={() => setReadBeforeOpen((open) => !open)}
        >
          Read before withdrawing
          <ChevronDown
            className={`size-5 transition-transform ${readBeforeOpen ? "rotate-180" : ""}`}
          />
        </button>
        {readBeforeOpen ? (
          <p className="px-4 pb-4 text-sm leading-5 text-[#666]">
            This account preview does not send real withdrawals. Provider availability, fees,
            and processing times can vary.
          </p>
        ) : null}
      </div>

      {filteredMethods.length ? (
        <div className="grid gap-2">
          {filteredMethods.map((method) => {
            const cryptoMethod = isCryptoWithdrawalMethod(method) ? method : null;

            return (
              <div
                key={method.title}
                className="overflow-hidden rounded-2xl border border-[#d4d4d4]"
              >
                <WithdrawalMethodCard
                  method={method}
                  onSelect={cryptoMethod ? () => onSelectMethod(cryptoMethod) : undefined}
                />
                {method.quickAccess ? (
                  <>
                    <button
                      type="button"
                      className="flex min-h-8 w-full items-center justify-between bg-[#2871d9] px-4 text-left text-xs text-white"
                      onClick={() => setQuickAccessNotice((shown) => !shown)}
                    >
                      Quick Access available. Set up now.
                      <ChevronRight className="size-4" />
                    </button>
                    {quickAccessNotice ? (
                      <p role="status" className="bg-white px-4 py-2 text-xs text-[#666]">
                        Quick Access setup is not connected in this preview.
                      </p>
                    ) : null}
                  </>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <p role="status" className="py-8 text-center text-sm text-[#666]">
          No withdrawal methods match “{search}”.
        </p>
      )}

      <p className="border-t border-[#d4d4d4] pt-4 text-sm leading-5 text-[#666]">
        Account preview only. No real withdrawals or payments are processed.
      </p>
    </section>
  );
}

function WithdrawalMethodCard({
  method,
  onSelect,
}: {
  method: WithdrawalMethod;
  onSelect?: () => void;
}) {
  const content = (
    <article className="min-h-[143px] bg-white px-5 py-5">
      <div className="mb-4 flex min-h-7 items-start justify-between gap-3">
        <h2 className="text-base font-bold leading-6 text-[#555]">{method.title}</h2>
        <div className="inline-flex items-center gap-1">
          <FundsMethodMark method={method} />
          {onSelect ? <ChevronRight className="size-5 shrink-0 text-[#222]" /> : null}
        </div>
      </div>
      <dl className="grid grid-cols-[100px_minmax(0,1fr)] gap-x-3 gap-y-1 text-[12px] leading-[17px]">
        <dt>Commission</dt>
        <dd>{method.commission}</dd>
        <dt>Average time</dt>
        <dd>{method.averageTime}</dd>
        <dt>Payment system limit</dt>
        <dd>{method.limit}</dd>
      </dl>
    </article>
  );

  return onSelect ? (
    <button
      type="button"
      aria-label={`Open ${method.title} withdrawal details`}
      className="block w-full text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2871d9]"
      onClick={onSelect}
    >
      {content}
    </button>
  ) : (
    content
  );
}

function WithdrawalDetailScreen({
  method,
  onComplete,
}: {
  method: CryptoWithdrawalMethod;
  onComplete: () => void;
}) {
  const transactPaperFunds = useTerminal((state) => state.transactPaperFunds);
  const [walletAddress, setWalletAddress] = useState("");
  const [amount, setAmount] = useState("");
  const [restrictionOpen, setRestrictionOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const numericAmount = Number(amount);
  const validAmount = Number.isFinite(numericAmount) && numericAmount > 0;
  const stablecoin = method.cryptoAsset === "USDT" || method.cryptoAsset === "USDC";
  const marketSymbol =
    method.cryptoAsset === "BTC" ? "BTCUSD" : method.cryptoAsset === "ETH" ? "ETHUSD" : undefined;
  const quote = marketSymbol ? market.quotes[marketSymbol] : undefined;
  const marketPrice =
    marketSymbol && quote && hasUsableQuote(marketSymbol) ? (quote.bid + quote.ask) / 2 : undefined;
  const estimatedCryptoAmount = !validAmount
    ? 0
    : stablecoin
      ? numericAmount
      : marketPrice && marketPrice > 0
        ? numericAmount / marketPrice
        : null;
  const estimateUnavailable = validAmount && estimatedCryptoAmount === null;
  const estimatedAmount =
    estimatedCryptoAmount === null
      ? "—"
      : estimatedCryptoAmount.toLocaleString("en-US", { maximumFractionDigits: 8 });

  return (
    <section className="grid content-start gap-3 px-4 pb-6 pt-3 text-[#555]">
      <div className="mb-2 flex items-center gap-2 text-[#202124]">
        <h2 className="text-xl font-bold leading-7">{method.title}</h2>
        <Info className="size-5 shrink-0" aria-label={`About ${method.title}`} />
      </div>

      <FundsMethodsAccountCard />

      <div className="flex items-start gap-4 rounded-2xl bg-[#fff0d6] px-4 py-4 text-[#684214]">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border-[3px] border-current text-lg font-bold leading-none">
          !
        </span>
        <p className="text-[15px] leading-[21px]">
          Be careful when entering your wallet number. Keep in mind that a transaction is
          irreversible.
        </p>
      </div>

      <div className="flex items-start gap-4 rounded-2xl bg-[#fff0d6] px-4 py-4 text-[#684214]">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border-[3px] border-current text-lg font-bold leading-none">
          !
        </span>
        <p className="text-[15px] leading-[21px]">
          Due to sanctions and compliance requirements, deposits and withdrawals made with HTX,
          xRocket, MEXC, and other sanctioned wallets may be blocked by third-party payment
          providers, and funds may be lost. Please use a different wallet or payment method.
        </p>
      </div>

      <div className="flex min-h-16 items-center justify-between gap-3 rounded-2xl bg-[#f3f3f3] px-5 py-4 text-[#555]">
        <div className="flex min-w-0 items-center gap-4">
          <FundsMethodMark method={method} />
          <span className="truncate text-base text-[#222]">{method.title}</span>
        </div>
        <ChevronRight className="size-6 shrink-0 text-[#222]" />
      </div>

      <input
        type="text"
        aria-label="Wallet address"
        autoComplete="off"
        placeholder="Wallet address"
        value={walletAddress}
        onChange={(event) => setWalletAddress(event.currentTarget.value)}
        className="h-16 w-full rounded-2xl border border-[#d4d4d4] bg-white px-4 text-base text-[#333] outline-none placeholder:text-[#777] focus:border-[#777]"
      />

      <div className="overflow-hidden rounded-2xl bg-[#f3f3f3]">
        <button
          type="button"
          aria-expanded={restrictionOpen}
          className="flex min-h-14 w-full items-center justify-between gap-3 px-4 text-left text-sm text-[#222]"
          onClick={() => setRestrictionOpen((open) => !open)}
        >
          You can use this method for withdrawal.
          <ChevronDown
            className={`size-6 shrink-0 transition-transform ${restrictionOpen ? "rotate-180" : ""}`}
          />
        </button>
        {restrictionOpen ? (
          <p className="px-4 pb-4 text-sm leading-5 text-[#666]">
            This account preview does not validate wallet eligibility or process withdrawals.
          </p>
        ) : null}
      </div>

      <div className="flex h-16 items-center rounded-2xl border border-[#d4d4d4] bg-white px-4">
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          aria-label="Withdrawal amount in USD"
          placeholder="Withdrawal amount"
          value={amount}
          onChange={(event) => {
            setAmount(event.currentTarget.value);
            setNotice("");
          }}
          className="min-w-0 flex-1 appearance-none bg-transparent text-base text-[#333] outline-none placeholder:text-[#777]"
        />
        <span className="border-l border-[#d4d4d4] pl-4 text-base font-medium text-[#222]">
          USD
        </span>
      </div>

      <div className="rounded-2xl bg-[#f3f3f3] px-5 py-5 text-[#222]">
        <p className="text-2xl font-bold leading-8">
          {estimatedAmount} {method.cryptoAsset}
        </p>
        <p className="mt-1 text-base leading-6">The approximate amount you get:</p>
        {estimateUnavailable ? (
          <p className="mt-1 text-xs text-[#666]">
            A live conversion quote is not available for this asset.
          </p>
        ) : null}
        <div className="my-5 border-t border-[#d4d4d4]" />
        <dl className="grid gap-3 text-sm leading-5">
          <div className="flex items-center justify-between gap-4">
            <dt className="text-[#666]">Commission:</dt>
            <dd>{method.commission}</dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-[#666]">Processing time:</dt>
            <dd className="text-right">{method.averageTime}</dd>
          </div>
        </dl>
      </div>

      <button
        type="button"
        className="min-h-16 w-full rounded-2xl bg-[#258f4f] px-4 text-base font-medium text-white transition-colors hover:bg-[#207c45] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#258f4f]"
        onClick={() => {
          const result = transactPaperFunds("withdrawal", numericAmount, method.title);
          if (!result.ok) {
            setNotice(result.error);
            return;
          }
          onComplete();
        }}
      >
        Confirm withdrawal
      </button>
      {notice ? (
        <p role="status" className="text-center text-sm text-[#666]">
          {notice}
        </p>
      ) : null}
    </section>
  );
}

function FundsMethodsAccountCard() {
  const balance = useTerminal((state) => state.balance);

  return (
    <div className="flex min-h-20 items-center justify-between rounded-2xl bg-[#f3f3f3] px-5 py-4">
      <div className="flex items-center gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#4e899b] text-[30px] font-medium leading-none text-white">
          $
        </span>
        <div>
          <p className="text-base font-bold leading-5 text-[#222]">${formatMoney(balance)}</p>
          <p className="text-sm leading-5 text-[#666]">
            Standard&nbsp; {FBS_DEMO_ACCOUNT_NUMBER}
          </p>
        </div>
      </div>
      <ChevronRight className="size-5 text-[#777]" />
    </div>
  );
}

function FundsMethodMark({ method }: { method: DepositMethod }) {
  const mark = method.mark;
  const tokenLogo = method.title.startsWith("USDC")
    ? "/payment-methods/usdc.svg"
    : "/payment-methods/usdt.svg";

  if (mark === "M-PESA") {
    return (
      <span className="relative block h-[18px] w-[92px] overflow-hidden" aria-hidden="true">
        <img
          src="/payment-methods/mpesa.svg"
          alt=""
          className="absolute left-0 top-[-20px] h-[55px] w-[92px] max-w-none"
        />
      </span>
    );
  }

  if (mark === "Mobile Money") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#686868]">
        <SmartphoneNfc className="size-6 text-[#30383a]" aria-hidden="true" />
        Mobile Money
      </span>
    );
  }

  if (mark === "TRC20") {
    return (
      <span className="inline-flex items-center gap-1 text-sm text-[#737b7d]">
        <img src={tokenLogo} alt="" aria-hidden="true" className="size-8 object-contain" />
        <img
          src="/payment-methods/trx.svg"
          alt=""
          aria-hidden="true"
          className="size-5 object-contain"
        />
        TRC20
      </span>
    );
  }

  if (mark === "BEP20" || mark === "BEP-20") {
    return (
      <span className="inline-flex items-center gap-1 text-sm text-[#737b7d]">
        <img src={tokenLogo} alt="" aria-hidden="true" className="size-8 object-contain" />
        <img
          src="/payment-methods/bnb.svg"
          alt=""
          aria-hidden="true"
          className="size-5 object-contain"
        />
        {mark}
      </span>
    );
  }

  if (mark === "ERC20") {
    return (
      <span className="inline-flex items-center gap-1 text-sm text-[#737b7d]">
        <img src={tokenLogo} alt="" aria-hidden="true" className="size-8 object-contain" />
        <img
          src="/payment-methods/eth.svg"
          alt=""
          aria-hidden="true"
          className="size-5 object-contain"
        />
        ERC20
      </span>
    );
  }

  if (mark === "POLYGON") {
    return (
      <span className="inline-flex items-center gap-1 text-sm text-[#737b7d]">
        <img src={tokenLogo} alt="" aria-hidden="true" className="size-8 object-contain" />
        <img
          src="/payment-methods/matic.svg"
          alt=""
          aria-hidden="true"
          className="size-5 object-contain"
        />
        POLYGON
      </span>
    );
  }

  if (mark === "bitcoin") {
    return (
      <img
        src="/payment-methods/btc.svg"
        alt=""
        aria-hidden="true"
        className="size-9 object-contain"
      />
    );
  }

  if (mark === "ethereum") {
    return (
      <img
        src="/payment-methods/eth.svg"
        alt=""
        aria-hidden="true"
        className="size-8 object-contain"
      />
    );
  }

  if (mark === "BNB") {
    return (
      <img
        src="/payment-methods/bnb.svg"
        alt=""
        aria-hidden="true"
        className="size-8 object-contain"
      />
    );
  }

  if (mark === "L") {
    return (
      <img
        src="/payment-methods/ltc.svg"
        alt=""
        aria-hidden="true"
        className="size-9 object-contain"
      />
    );
  }

  if (mark === "VISA") {
    return (
      <img
        src="/payment-methods/visa.svg"
        alt=""
        aria-hidden="true"
        className="size-8 object-contain"
      />
    );
  }

  if (mark === "airtel") {
    return (
      <span className="inline-flex items-center gap-1 text-sm font-bold text-[#d8333a]">
        <img
          src="/payment-methods/airtel.svg"
          alt=""
          aria-hidden="true"
          className="size-7 object-contain"
        />
        airtel
      </span>
    );
  }

  if (mark === "Skrill" || mark === "NETELLER") {
    const logo = mark === "Skrill" ? "skrill.svg" : "neteller.svg";
    return (
      <img
        src={`/payment-methods/${logo}`}
        alt=""
        aria-hidden="true"
        className="h-5 w-[84px] object-contain"
      />
    );
  }

  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#737b7d]">
      <CircleDollarSign className="size-7 text-[#4da994]" aria-hidden="true" />
      {mark}
    </span>
  );
}

function FundsMethodsSearch({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex h-10 items-center gap-3 rounded-full border border-[#d4d4d4] px-3 text-[#777]">
      <Search className="size-5 shrink-0" />
      <input
        type="search"
        aria-label={label}
        placeholder="Search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-w-0 flex-1 bg-transparent text-sm text-[#444] outline-none placeholder:text-[#777]"
      />
    </label>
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
  const withdrawalDeadline =
    entry.simulated && entry.kind === "withdrawal" && entry.createdAt !== undefined
      ? entry.createdAt + PAPER_WITHDRAWAL_PROCESSING_MS
      : null;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (withdrawalDeadline === null) return;
    const remaining = withdrawalDeadline - Date.now();
    if (remaining <= 0) return;

    const timeout = window.setTimeout(() => setNow(Date.now()), remaining + 25);
    return () => window.clearTimeout(timeout);
  }, [withdrawalDeadline]);

  const withdrawalStatus =
    entry.simulated && entry.kind === "withdrawal" && entry.createdAt !== undefined
      ? getPaperWithdrawalStatus(entry.createdAt, now)
      : null;
  const isProcessing =
    withdrawalStatus === "processing" ||
    (entry.simulated === true && entry.kind === "deposit");
  const statusLabel =
    entry.status === "failed"
      ? "Failed"
      : isProcessing
        ? "Processing"
        : "Successful";
  const Icon =
    entry.kind === "deposit" ? Plus : entry.kind === "withdrawal" ? ArrowUp : ArrowLeftRight;
  const StatusIcon =
    entry.status === "failed" ? X : isProcessing ? Clock : Check;
  const statusColor =
    entry.status === "failed"
      ? "bg-fbs-funds-error"
      : isProcessing
        ? "bg-fbs-funds-muted"
        : "bg-fbs-funds-success";

  return (
    <li className="border-b border-line/60">
      <button
        type="button"
        className="flex min-h-16 w-full items-start gap-4 pt-1.5 text-left"
        aria-label={`${cleanLegacyDisplayCopy(entry.title)}, ${entry.amount}. ${expanded ? "Hide" : "View"} details`}
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <span className="relative flex size-8 shrink-0 items-center justify-center rounded-full bg-fbs-funds-icon text-white">
          <Icon className="size-5" />
          {entry.status ? (
            <span
              aria-label={statusLabel}
              className={`absolute -bottom-1 -right-1 flex size-[18px] items-center justify-center rounded-full ${statusColor}`}
            >
              <StatusIcon className="size-3" strokeWidth={3} />
            </span>
          ) : null}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-base leading-6">{cleanLegacyDisplayCopy(entry.title)}</p>
          {entry.detail ? (
            <p className="truncate text-sm leading-5 text-fbs-funds-muted">
              {cleanLegacyDisplayCopy(entry.detail)}
            </p>
          ) : null}
        </div>
        <p className="shrink-0 whitespace-nowrap text-base leading-6 tabular-nums">
          {entry.amount}
        </p>
      </button>
      {expanded ? (
        <div className="ml-12 grid gap-1 pb-3 text-sm text-fbs-funds-muted">
          <p>{date}</p>
          <p>Status: {statusLabel}</p>
          <p>{cleanLegacyDisplayCopy(entry.detail ?? "Account activity")}</p>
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
      detail: transaction.detail ?? "Account activity",
      createdAt: transaction.createdAt,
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
            setNotice("Economic Calendar isn't connected in this companion.")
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
            setNotice("This profile is display-only; sign-in and security aren't connected.")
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
          onClick={() => setNotice("Live chat isn't available in this companion.")}
        />
        <MoreOption
          icon={<FileText className="size-8" />}
          title="Legal documents"
          onClick={() =>
            setNotice("Trades in Meridian and this companion aren't sent to FBS.")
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
        <summary className="cursor-pointer text-sm text-mute">Account tools</summary>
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
            Reset account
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
