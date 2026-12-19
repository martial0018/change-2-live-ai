import {
  Bell,
  ChartCandlestick,
  ChartColumn,
  ChartLine,
  Crosshair,
  Minus,
  Plus,
  SquarePlus,
} from "lucide-react";
import { useState } from "react";
import { market } from "@/lib/terminal/engine";
import { useMarketRev, useTerminal } from "@/lib/terminal/store";
import { TIMEFRAMES, type ChartType, type Indicators, type Timeframe } from "@/lib/terminal/types";

const CHARTS: { id: ChartType; label: string; icon: typeof ChartCandlestick }[] = [
  { id: "candle", label: "Candlesticks", icon: ChartCandlestick },
  { id: "bar", label: "Bar chart", icon: ChartColumn },
  { id: "line", label: "Line chart", icon: ChartLine },
];

export function ToolBar() {
  const symbol = useTerminal((s) => s.symbol);
  const timeframe = useTerminal((s) => s.timeframe);
  const chartType = useTerminal((s) => s.chartType);
  const tool = useTerminal((s) => s.tool);
  const oneClick = useTerminal((s) => s.oneClick);
  const indicators = useTerminal((s) => s.indicators);
  const openDialog = useTerminal((s) => s.openDialog);
  const setTimeframe = useTerminal((s) => s.setTimeframe);
  const setChartType = useTerminal((s) => s.setChartType);
  const setTool = useTerminal((s) => s.setTool);
  const setOneClick = useTerminal((s) => s.setOneClick);
  const toggleIndicator = useTerminal((s) => s.toggleIndicator);
  const requestChart = useTerminal((s) => s.requestChart);
  const [indiOpen, setIndiOpen] = useState(false);

  return (
    <div className="hidden h-12 shrink-0 items-center gap-1 overflow-x-auto border-b border-line bg-desk px-1 scroll-thin md:flex md:h-9">
      <IconButton label="New order (F9)" onClick={() => openDialog({ type: "order", symbol })}>
        <SquarePlus className="size-4" />
      </IconButton>
      <span className="mx-1 h-5 w-px shrink-0 bg-line" />
      {CHARTS.map((item) => (
        <IconButton key={item.id} label={item.label} active={chartType === item.id} onClick={() => setChartType(item.id)}>
          <item.icon className="size-4" />
        </IconButton>
      ))}
      <span className="mx-1 h-5 w-px shrink-0 bg-line" />
      {TIMEFRAMES.map((tf) => (
        <button
          key={tf}
          type="button"
          className={`h-11 shrink-0 px-2 font-mono text-tick md:h-8 ${
            timeframe === tf ? "bg-accent text-on-accent" : "text-mute hover:bg-raised hover:text-ink"
          }`}
          onClick={() => setTimeframe(tf as Timeframe)}
        >
          {tf}
        </button>
      ))}
      <span className="mx-1 h-5 w-px shrink-0 bg-line" />
      <div className="relative">
        <button
          type="button"
          className="h-11 shrink-0 px-2 text-tick text-mute hover:bg-raised hover:text-ink md:h-8"
          onClick={() => setIndiOpen((open) => !open)}
        >
          Indicators
        </button>
        {indiOpen ? (
          <ul className="absolute left-0 top-full z-30 w-52 border border-line bg-panel py-1 shadow-xl">
            <IndiRow label="SMA 20" on={indicators.sma} onClick={() => toggleIndicator("sma")} />
            <IndiRow label="EMA 50" on={indicators.ema} onClick={() => toggleIndicator("ema")} />
            <IndiRow label="Bollinger Bands" on={indicators.bb} onClick={() => toggleIndicator("bb")} />
            <IndiRow label="RSI 14" on={indicators.rsi} onClick={() => toggleIndicator("rsi")} />
            <IndiRow label="MACD" on={indicators.macd} onClick={() => toggleIndicator("macd")} />
          </ul>
        ) : null}
      </div>
      <IconButton label="Crosshair" active={tool === "cross"} onClick={() => setTool("cross")}>
        <Crosshair className="size-4" />
      </IconButton>
      <IconButton label="Horizontal line" active={tool === "hline"} onClick={() => setTool("hline")}>
        <Minus className="size-4" />
      </IconButton>
      <IconButton label="Zoom in" onClick={() => requestChart("in")}>
        <Plus className="size-4" />
      </IconButton>
      <IconButton label="Alert" onClick={() => openDialog({ type: "alert", symbol, price: 0 })}>
        <Bell className="size-4" />
      </IconButton>
      <button
        type="button"
        className={`h-11 shrink-0 px-2 text-tick md:h-8 ${
          oneClick ? "bg-accent text-on-accent" : "text-mute hover:bg-raised hover:text-ink"
        }`}
        onClick={() => setOneClick(!oneClick)}
      >
        One-click
      </button>
      <LiveDot />
    </div>
  );
}

function LiveDot() {
  const rev = useMarketRev();
  const live = rev > 0 && (market.quotes.EURUSD?.time ?? 0) > 0;
  return (
    <span className="ml-auto flex shrink-0 items-center gap-2 pr-2 text-tick text-mute">
      <span className={`size-2 rounded-full ${live ? "bg-up" : "bg-faint"}`} />
      {live ? "Live quotes" : "Connecting"}
    </span>
  );
}

function IconButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`flex h-11 w-11 shrink-0 items-center justify-center md:h-8 md:w-8 ${
        active ? "bg-accent text-on-accent" : "text-mute hover:bg-raised hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

function IndiRow({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <li>
      <button type="button" className="flex h-9 w-full items-center px-3 text-left text-data hover:bg-raised" onClick={onClick}>
        {on ? "✓  " : ""}
        {label}
      </button>
    </li>
  );
}
