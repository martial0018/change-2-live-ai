import { useEffect, useRef, useState, type CSSProperties } from "react";
import { drawChart, priceAtY, readChartColors, type ChartGeometry } from "@/components/terminal/draw-chart";
import { market } from "@/lib/terminal/engine";
import { clamp } from "@/lib/terminal/math";
import { getSymbol, pointOf } from "@/lib/terminal/symbols";
import { useMarketRev, useTerminal } from "@/lib/terminal/store";
import type { Bar, Timeframe } from "@/lib/terminal/types";

type HistoryStatus = {
  key: string;
  state: "loading" | "ready" | "error";
  message?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseHistoryPayload(payload: unknown, symbol: string, timeframe: Timeframe): Bar[] {
  if (
    !isRecord(payload) ||
    payload.source !== "Biquote" ||
    payload.symbol !== symbol ||
    payload.timeframe !== timeframe ||
    !Array.isArray(payload.bars)
  ) {
    throw new Error("Biquote returned an invalid historical-data response.");
  }
  const bars: Bar[] = [];
  for (const value of payload.bars) {
    if (
      !isRecord(value) ||
      typeof value.time !== "number" ||
      typeof value.open !== "number" ||
      typeof value.high !== "number" ||
      typeof value.low !== "number" ||
      typeof value.close !== "number" ||
      typeof value.volume !== "number" ||
      !Object.values(value).every((item) => typeof item === "number" && Number.isFinite(item))
    ) {
      throw new Error("Biquote returned a malformed historical candle.");
    }
    bars.push({
      time: value.time,
      open: value.open,
      high: value.high,
      low: value.low,
      close: value.close,
      volume: value.volume,
    });
  }
  if (bars.length === 0) throw new Error("Biquote returned no historical candles.");
  return bars;
}

export function ChartPane({ chrome = "desk" }: { chrome?: "desk" | "phone" }) {
  const rev = useMarketRev();
  const symbol = useTerminal((s) => s.symbol);
  const timeframe = useTerminal((s) => s.timeframe);
  const chartType = useTerminal((s) => s.chartType);
  const indicators = useTerminal((s) => s.indicators);
  const tool = useTerminal((s) => s.tool);
  const hlines = useTerminal((s) => s.hlines);
  const positions = useTerminal((s) => s.positions);
  const chartCommand = useTerminal((s) => s.chartCommand);
  const clearChartCommand = useTerminal((s) => s.clearChartCommand);
  const addHLine = useTerminal((s) => s.addHLine);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const geoRef = useRef<ChartGeometry | null>(null);
  const dragRef = useRef<{ x: number; fromEnd: number } | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [slots, setSlots] = useState(140);
  const [fromEnd, setFromEnd] = useState(0);
  const [cross, setCross] = useState<{ x: number; y: number } | null>(null);
  const [historyStatus, setHistoryStatus] = useState<HistoryStatus | null>(null);

  useEffect(() => {
    market.ensure(symbol, timeframe);
    const key = `${symbol}|${timeframe}`;
    const controller = new AbortController();
    setHistoryStatus({ key, state: "loading" });
    void (async () => {
      try {
        const query = new URLSearchParams({ symbol, timeframe });
        const response = await fetch(`/api/history?${query}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const payload: unknown = await response.json();
        if (!response.ok) {
          const message =
            isRecord(payload) && typeof payload.error === "string"
              ? payload.error
              : `History request failed (${response.status}).`;
          throw new Error(message);
        }
        const bars = parseHistoryPayload(payload, symbol, timeframe);
        if (!controller.signal.aborted) {
          market.replaceHistoricalBars(symbol, timeframe, bars);
          setHistoryStatus({ key, state: "ready" });
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setHistoryStatus({
            key,
            state: "error",
            message: error instanceof Error ? error.message : "Unable to load historical candles.",
          });
        }
      }
    })();

    return () => controller.abort();
  }, [symbol, timeframe]);

  useEffect(() => {
    setSlots(chrome === "phone" ? 42 : 140);
    setFromEnd(0);
  }, [chrome, symbol, timeframe]);

  useEffect(() => {
    if (!chartCommand) return;
    if (chartCommand === "in") setSlots((value) => clamp(Math.round(value * 0.8), 24, 420));
    if (chartCommand === "out") setSlots((value) => clamp(Math.round(value * 1.25), 24, 420));
    if (chartCommand === "fit") {
      setSlots(140);
      setFromEnd(0);
    }
    clearChartCommand();
  }, [chartCommand, clearChartCommand]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const observer = new ResizeObserver(() => {
      const rect = wrap.getBoundingClientRect();
      setSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
    });
    observer.observe(wrap);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const factor = event.deltaY > 0 ? 1.12 : 0.88;
      setSlots((value) => clamp(Math.round(value * factor), 24, 420));
    };
    wrap.addEventListener("wheel", onWheel, { passive: false });
    return () => wrap.removeEventListener("wheel", onWheel);
  }, []);

  const bars = rev === 0 ? [] : market.peek(symbol, timeframe);
  const spec = getSymbol(symbol);
  const currentHistory = historyStatus?.key === `${symbol}|${timeframe}` ? historyStatus : null;

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap || !spec || size.width < 20 || size.height < 20) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(size.width * dpr);
    canvas.height = Math.floor(size.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    geoRef.current = drawChart({
      ctx,
      width: size.width,
      height: size.height,
      bars: market.peek(symbol, timeframe),
      slots,
      fromEnd,
      digits: spec.digits,
      chartType,
      indicators,
      hlines: hlines.filter((line) => line.symbol === symbol).map((line) => line.price),
      tradeLines: positions
        .filter((position) => position.symbol === symbol)
        .map((position) => ({
          price: position.openPrice,
          side: position.side,
          volume: position.volume,
        })),
      cross,
      colors: readChartColors(wrap),
      timeframe,
      symbol,
      showVolume: chrome !== "phone",
      showOhlc: chrome !== "phone",
      axisWidth: chrome === "phone" ? 76 : undefined,
      priceLines: chrome === "phone" ? 18 : undefined,
      phone: chrome === "phone",
      quoteBid: chrome === "phone" ? market.quotes[symbol]?.bid : undefined,
      quoteAsk: chrome === "phone" ? market.quotes[symbol]?.ask : undefined,
    });
  }, [
    rev,
    slots,
    fromEnd,
    spec,
    size.width,
    size.height,
    chartType,
    chrome,
    indicators,
    hlines,
    positions,
    cross,
    timeframe,
    symbol,
  ]);

  const quote = market.quotes[symbol];
  const spread = spec ? spec.spreadPoints : 0;

  return (
    <section
      className="flex h-full min-h-0 flex-col"
      style={chrome === "phone" ? ({
        "--color-chart": "#ffffff",
        "--color-grid": "#e8e8e8",
        "--color-axis": "#fafafa",
        "--color-ink": "#202020",
        "--color-mute": "#777777",
        "--color-faint": "#8d8d8d",
        "--color-up": "#19a6a3",
        "--color-down": "#e25a61",
        "--color-accent": "#1e88e5",
        background: "#ffffff",
      } as CSSProperties) : undefined}
    >
      {chrome === "phone" ? null : (
      <header className="flex h-8 shrink-0 items-center gap-3 border-b border-line bg-panel px-2">
        <h2 className="font-mono text-data font-medium">{symbol}</h2>
        <span className="truncate text-tick text-mute">{spec?.description}</span>
        <span className="text-tick text-accent">{timeframe}</span>
        <span className="ml-auto font-mono text-tick text-mute">
          Spr {spread}
          {quote && spec ? ` · ${quote.bid.toFixed(spec.digits)} / ${quote.ask.toFixed(spec.digits)}` : ""}
        </span>
      </header>
      )}
      <div
        ref={wrapRef}
        className="relative min-h-0 flex-1 touch-none"
        onPointerDown={(event) => {
          if (chrome !== "phone" && tool !== "cross") return;
          if (chrome === "phone" && tool === "cross") {
            const rect = event.currentTarget.getBoundingClientRect();
            setCross({ x: event.clientX - rect.left, y: event.clientY - rect.top });
          }
          dragRef.current = { x: event.clientX, fromEnd };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (chrome !== "phone" || (tool === "cross" && dragRef.current)) {
            setCross({ x: event.clientX - rect.left, y: event.clientY - rect.top });
          }
          const drag = dragRef.current;
          const geo = geoRef.current;
          if (!drag || !geo) return;
          if (chrome !== "phone" && tool !== "cross") return;
          const shift = Math.round((event.clientX - drag.x) / Math.max(geo.slot, 1));
          const maxFrom = Math.max(0, bars.length - 8);
          setFromEnd(clamp(drag.fromEnd + shift, 0, maxFrom));
        }}
        onPointerUp={(event) => {
          const drag = dragRef.current;
          dragRef.current = null;
          if (tool !== "hline" || !spec) return;
          if (drag && Math.abs(event.clientX - drag.x) > 4) return;
          const geo = geoRef.current;
          if (!geo) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const y = event.clientY - rect.top;
          if (y < geo.main.top || y > geo.main.top + geo.main.height) return;
          addHLine(symbol, priceAtY(y, geo.main));
        }}
        onPointerLeave={() => {
          if (chrome !== "phone" || tool !== "cross") setCross(null);
        }}
        onDoubleClick={() => {
          setSlots(140);
          setFromEnd(0);
        }}
      >
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
        {currentHistory?.state === "loading" ? (
          <p className="absolute right-2 top-2 rounded bg-panel/90 px-2 py-1 text-tick text-mute">
            Loading Biquote history…
          </p>
        ) : currentHistory?.state === "error" ? (
          <p
            className="absolute right-2 top-2 z-10 max-w-[85%] rounded border border-down/40 bg-panel/95 px-2 py-1 text-tick text-down"
            role="status"
            title={currentHistory.message}
          >
            Historical data unavailable; showing simulated bars.
          </p>
        ) : null}
        {chrome === "phone" && spec ? (
          <div className="pointer-events-none absolute left-2 top-2 z-10 leading-tight text-[#202020]">
            <p className="flex items-baseline gap-1 text-base">
              <span className="font-semibold text-[#2878b9]">
                {symbol}.{spec.category === "crypto" ? "s" : "m"}
              </span>
              <span className="text-xs text-[#2878b9]">▾</span>
              <span className="text-base text-[#202020]">{timeframe}</span>
            </p>
            <p className="mt-1 text-base">{spec.description}</p>
          </div>
        ) : null}
        {chrome === "phone" ? (
          <span className="pointer-events-none absolute bottom-5 right-3 z-10 text-lg leading-none tracking-[0.15em] text-[#202020]" aria-hidden="true">
            •••
          </span>
        ) : null}
        {bars.length === 0 ? (
          <p className="absolute inset-0 flex items-center justify-center text-data text-mute">
            Preparing {symbol} {timeframe}
          </p>
        ) : null}
        {tool === "hline" ? (
          <p className="pointer-events-none absolute bottom-8 left-3 text-tick text-accent">
            Click the chart to drop a level · point {pointOf(spec?.digits ?? 5)}
          </p>
        ) : null}
      </div>
    </section>
  );
}
