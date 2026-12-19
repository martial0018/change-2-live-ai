import { useEffect, useState } from "react";
import { useTerminal } from "@/lib/terminal/store";
import type { ChartType, Indicators, Timeframe } from "@/lib/terminal/types";
import { TIMEFRAMES } from "@/lib/terminal/types";

type Item = {
  label: string;
  hint?: string;
  onSelect: () => void;
  active?: boolean;
};

const INDICATORS: { key: keyof Indicators; label: string }[] = [
  { key: "sma", label: "Moving Average (SMA 20)" },
  { key: "ema", label: "Exponential MA (EMA 50)" },
  { key: "bb", label: "Bollinger Bands" },
  { key: "rsi", label: "Relative Strength Index" },
  { key: "macd", label: "MACD" },
];

export function MenuBar() {
  const [open, setOpen] = useState<string | null>(null);
  const symbol = useTerminal((s) => s.symbol);
  const leverage = useTerminal((s) => s.leverage);
  const indicators = useTerminal((s) => s.indicators);
  const chartType = useTerminal((s) => s.chartType);
  const timeframe = useTerminal((s) => s.timeframe);
  const showWatch = useTerminal((s) => s.showWatch);
  const showNav = useTerminal((s) => s.showNav);
  const showToolbox = useTerminal((s) => s.showToolbox);
  const oneClick = useTerminal((s) => s.oneClick);
  const openDialog = useTerminal((s) => s.openDialog);
  const toggleIndicator = useTerminal((s) => s.toggleIndicator);
  const setChartType = useTerminal((s) => s.setChartType);
  const setTimeframe = useTerminal((s) => s.setTimeframe);
  const togglePanel = useTerminal((s) => s.togglePanel);
  const setTool = useTerminal((s) => s.setTool);
  const setOneClick = useTerminal((s) => s.setOneClick);
  const requestChart = useTerminal((s) => s.requestChart);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(null);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);

  const menus: { id: string; label: string; items: Item[] }[] = [
    {
      id: "file",
      label: "File",
      items: [
        { label: "New order", hint: "F9", onSelect: () => openDialog({ type: "order", symbol }) },
        { label: "Reset demo account", onSelect: () => openDialog({ type: "reset" }) },
      ],
    },
    {
      id: "view",
      label: "View",
      items: [
        { label: "Market Watch", active: showWatch, onSelect: () => togglePanel("showWatch") },
        { label: "Navigator", active: showNav, onSelect: () => togglePanel("showNav") },
        { label: "Toolbox", active: showToolbox, onSelect: () => togglePanel("showToolbox") },
      ],
    },
    {
      id: "insert",
      label: "Insert",
      items: [
        ...INDICATORS.map((item) => ({
          label: item.label,
          active: indicators[item.key],
          onSelect: () => toggleIndicator(item.key),
        })),
        { label: "Horizontal line", onSelect: () => setTool("hline") },
        {
          label: "Alert at last price",
          onSelect: () => openDialog({ type: "alert", symbol, price: 0 }),
        },
      ],
    },
    {
      id: "charts",
      label: "Charts",
      items: [
        {
          label: "Candlesticks",
          active: chartType === "candle",
          onSelect: () => setChartType("candle"),
        },
        { label: "Bars", active: chartType === "bar", onSelect: () => setChartType("bar") },
        { label: "Line", active: chartType === "line", onSelect: () => setChartType("line") },
        { label: "Heikin Ashi", active: chartType === "ha", onSelect: () => setChartType("ha") },
        ...TIMEFRAMES.map((tf) => ({
          label: tf,
          active: timeframe === tf,
          onSelect: () => setTimeframe(tf as Timeframe),
        })),
        { label: "Reset zoom", onSelect: () => requestChart("fit") },
      ],
    },
    {
      id: "tools",
      label: "Tools",
      items: [
        { label: "Options", onSelect: () => openDialog({ type: "options" }) },
        {
          label: oneClick ? "Disable one-click" : "Enable one-click",
          onSelect: () => setOneClick(!oneClick),
        },
        { label: "New alert", onSelect: () => openDialog({ type: "alert", symbol, price: 0 }) },
      ],
    },
    {
      id: "window",
      label: "Window",
      items: [
        {
          label: "Restore panels",
          onSelect: () => {
            if (!showWatch) togglePanel("showWatch");
            if (!showNav) togglePanel("showNav");
            if (!showToolbox) togglePanel("showToolbox");
            requestChart("fit");
          },
        },
      ],
    },
    {
      id: "help",
      label: "Help",
      items: [
        { label: "About Meridian", onSelect: () => openDialog({ type: "about" }) },
        { label: "Open FBS Companion", onSelect: () => window.location.assign("/fbs") },
        { label: "Open Vantex AI Bot", onSelect: () => window.location.assign("/vantex") },
      ],
    },
  ];

  return (
    <header className="hidden h-11 shrink-0 items-center gap-1 border-b border-line bg-panel px-2 md:flex md:h-8">
      <div className="mr-1 flex items-center gap-2 pr-2">
        <Mark />
        <span className="text-ui font-medium tracking-wide">Meridian</span>
      </div>
      <button
        type="button"
        className="h-11 px-3 text-ui text-mute hover:text-ink md:hidden"
        onClick={() => openDialog({ type: "menu" })}
      >
        Menu
      </button>
      <nav className="hidden items-center md:flex" aria-label="Terminal">
        {menus.map((menu) => (
          <div key={menu.id} className="relative">
            <button
              type="button"
              className={`h-8 px-2 text-data ${open === menu.id ? "bg-raised text-ink" : "text-mute hover:text-ink"}`}
              aria-expanded={open === menu.id}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => setOpen((current) => (current === menu.id ? null : menu.id))}
              onMouseEnter={() => {
                if (open) setOpen(menu.id);
              }}
            >
              {menu.label}
            </button>
            {open === menu.id ? (
              <ul
                className="absolute left-0 top-full z-30 min-w-56 border border-line bg-panel py-1 shadow-xl"
                onPointerDown={(event) => event.stopPropagation()}
              >
                {menu.items.map((item) => (
                  <li key={item.label}>
                    <button
                      type="button"
                      className="flex h-8 w-full items-center justify-between gap-4 px-3 text-left text-data text-ink hover:bg-raised"
                      onClick={() => {
                        item.onSelect();
                        setOpen(null);
                      }}
                    >
                      <span>{item.active ? `✓  ${item.label}` : item.label}</span>
                      {item.hint ? <span className="text-tick text-mute">{item.hint}</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ))}
      </nav>
      <div className="ml-auto truncate text-tick text-mute">Leverage · 1:{leverage}</div>
      <span className="sr-only">Chart type {chartType as ChartType}</span>
    </header>
  );
}

function Mark() {
  return (
    <svg viewBox="0 0 16 16" className="size-4 shrink-0" aria-hidden="true">
      <rect x="1" y="8" width="3" height="6" className="fill-up" />
      <rect x="6" y="3" width="3" height="11" className="fill-down" />
      <rect x="11" y="6" width="3" height="8" className="fill-accent" />
    </svg>
  );
}
