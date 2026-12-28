import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  drawChart,
  priceAtY,
  readChartColors,
  type ChartGeometry,
} from "@/components/terminal/draw-chart";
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

const PHONE_PERIOD_LABELS: { label: Timeframe; angle: number }[] = [
  { label: "M15", angle: 0 },
  { label: "M30", angle: 360 / 14 },
  { label: "H1", angle: (2 * 360) / 14 },
  { label: "H4", angle: (3 * 360) / 14 },
  { label: "D1", angle: (4 * 360) / 14 },
  { label: "W1", angle: (5 * 360) / 14 },
  { label: "MN", angle: (6 * 360) / 14 },
  { label: "M1", angle: (12 * 360) / 14 },
  { label: "M5", angle: (13 * 360) / 14 },
];

function PhoneRadialMenu({
  onPeriod,
  onClose,
  onCrosshair,
  onHLine,
  onIndicator,
  onFit,
}: {
  onPeriod: (period: Timeframe) => void;
  onClose: () => void;
  onCrosshair: () => void;
  onHLine: () => void;
  onIndicator: () => void;
  onFit: () => void;
}) {
  return (
    <div
      className="absolute inset-0 z-40"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onClose}
    >
      <svg
        viewBox="5 30 720 720"
        width="100%"
        style={{ display: "block", width: "285px", maxWidth: "100%", margin: "0 auto" }}
        role="img"
        aria-label="Radial menu ring with timeframes M1 to MN and tool icons"
        onClick={(event) => event.stopPropagation()}
      >
        <title>Radial menu ring</title>
        <circle cx="365" cy="390" r="285" fill="none" stroke="#3385ff" strokeWidth="150" />
        <g
          fontFamily="var(--font-sans), Roboto, Arial, sans-serif"
          fontSize="37"
          fontWeight="500"
          fill="#fff"
          stroke="#fff"
          strokeWidth="1.2"
          textAnchor="middle"
        >
          {PHONE_PERIOD_LABELS.map(({ label, angle }) => (
            <g key={label} transform={`rotate(${angle} 365 390)`}>
              <text
                x="365"
                y="105"
                dy=".35em"
                role="button"
                tabIndex={0}
                style={{ cursor: "pointer" }}
                onClick={(event) => {
                  event.stopPropagation();
                  onPeriod(label);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onPeriod(label);
                  }
                }}
              >
                {label}
              </text>
            </g>
          ))}
        </g>
        <g fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
          <g
            transform="translate(365 668)"
            role="button"
            tabIndex={0}
            aria-label="Trend indicator"
            style={{ cursor: "pointer" }}
            onClick={(event) => {
              event.stopPropagation();
              onIndicator();
            }}
          >
            <path d="M-30 20L30 -20" strokeWidth="5.5" />
            <path d="M-34 -2C-22 -18 -10 -16 0 0S22 18 34 2" stroke="#3385ff" strokeWidth="17" />
            <path d="M-34 -2C-22 -18 -10 -16 0 0S22 18 34 2" strokeWidth="5.5" />
          </g>
          <g
            transform="translate(241 640)"
            role="button"
            tabIndex={0}
            aria-label="Crosshair"
            style={{ cursor: "pointer" }}
            onClick={(event) => {
              event.stopPropagation();
              onCrosshair();
            }}
          >
            <path d="M-29 0H-10M10 0H29M0 -29V-10M0 10V29" />
            <circle r="3.5" strokeWidth="3.5" />
          </g>
          <g
            transform="translate(142 562)"
            role="button"
            tabIndex={0}
            aria-label="Indicators"
            style={{ cursor: "pointer" }}
            onClick={(event) => {
              event.stopPropagation();
              onIndicator();
            }}
          >
            <path d="M-21 -24V24M0 -24V24M21 -24V24" strokeWidth="5" />
            <circle cx="-21" cy="0" r="7" fill="#3385ff" strokeWidth="5" />
            <circle cx="0" cy="-19" r="7" fill="#3385ff" strokeWidth="5" />
            <circle cx="21" cy="8" r="7" fill="#3385ff" strokeWidth="5" />
          </g>
          <g
            transform="translate(87 447)"
            role="button"
            tabIndex={0}
            aria-label="Horizontal line"
            style={{ cursor: "pointer" }}
            onClick={(event) => {
              event.stopPropagation();
              onHLine();
            }}
          >
            <path d="M-11 -3H-24V22H-11" />
            <circle cx="10" cy="-9" r="16" />
            <path d="M10 4L27 22H-7Z" />
          </g>
          <g
            transform="translate(87 320)"
            role="button"
            tabIndex={0}
            aria-label="Fit chart"
            style={{ cursor: "pointer" }}
            onClick={(event) => {
              event.stopPropagation();
              onFit();
            }}
          >
            <path d="M-12 -8V-16a6 6 0 0 1 6 -6H19a6 6 0 0 1 6 6V8a6 6 0 0 1 -6 6H12" />
            <rect x="-25" y="-8" width="37" height="30" rx="6" />
          </g>
        </g>
      </svg>
    </div>
  );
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

export function ChartPane({
  chrome = "desk",
  radialMenuOpen = false,
  onRadialMenuClose,
  onOpenSymbols,
}: {
  chrome?: "desk" | "phone";
  radialMenuOpen?: boolean;
  onRadialMenuClose?: () => void;
  onOpenSymbols?: () => void;
}) {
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
  const setTimeframe = useTerminal((s) => s.setTimeframe);
  const setTool = useTerminal((s) => s.setTool);
  const toggleIndicator = useTerminal((s) => s.toggleIndicator);
  const requestChart = useTerminal((s) => s.requestChart);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const geoRef = useRef<ChartGeometry | null>(null);
  const dragRef = useRef<{ x: number; fromEnd: number } | null>(null);
  const phonePointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{
    distance: number;
    slots: number;
    fromEnd: number;
    anchorFraction: number;
  } | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [slots, setSlots] = useState(chrome === "phone" ? 72 : 140);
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
    setSlots(chrome === "phone" ? 72 : 140);
    setFromEnd(0);
    dragRef.current = null;
    phonePointersRef.current.clear();
    pinchRef.current = null;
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
    const nativeDpr = window.devicePixelRatio || 1;
    const dpr = chrome === "phone" ? Math.min(Math.max(nativeDpr, 2), 3) : Math.min(nativeDpr, 2);
    const pixelWidth = Math.floor(size.width * dpr);
    const pixelHeight = Math.floor(size.height * dpr);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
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
  const finishPhonePointer = (pointerId: number) => {
    const pointers = phonePointersRef.current;
    const wasPinching = pinchRef.current !== null || pointers.size > 1;
    pointers.delete(pointerId);
    if (pointers.size === 1) {
      const remaining = pointers.values().next().value;
      dragRef.current = remaining ? { x: remaining.x, fromEnd } : null;
    } else {
      pinchRef.current = null;
      dragRef.current = null;
    }
    return wasPinching;
  };

  return (
    <section
      className="flex h-full min-h-0 flex-col"
      style={
        chrome === "phone"
          ? ({
              "--color-chart": "#ffffff",
              "--color-grid": "#e8e8e8",
              "--color-axis": "#fafafa",
              "--color-ink": "#202020",
              "--color-mute": "#777777",
              "--color-faint": "#8d8d8d",
              "--color-up": "#2ca69c",
              "--color-down": "#e2555a",
              "--color-accent": "#1e88e5",
              background: "#ffffff",
            } as CSSProperties)
          : undefined
      }
    >
      {chrome === "phone" ? null : (
        <header className="flex h-8 shrink-0 items-center gap-3 border-b border-line bg-panel px-2">
          <h2 className="font-mono text-data font-medium">{symbol}</h2>
          <span className="truncate text-tick text-mute">{spec?.description}</span>
          <span className="text-tick text-accent">{timeframe}</span>
          <span className="ml-auto font-mono text-tick text-mute">
            Spr {spread}
            {quote && spec
              ? ` · ${quote.bid.toFixed(spec.digits)} / ${quote.ask.toFixed(spec.digits)}`
              : ""}
          </span>
        </header>
      )}
      <div
        ref={wrapRef}
        className="relative min-h-0 flex-1 touch-none"
        onPointerDown={(event) => {
          if (chrome === "phone") {
            const rect = event.currentTarget.getBoundingClientRect();
            const pointers = phonePointersRef.current;
            pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
            event.currentTarget.setPointerCapture(event.pointerId);
            if (pointers.size >= 2) {
              const [first, second] = Array.from(pointers.values());
              const geometry = geoRef.current;
              pinchRef.current = {
                distance: Math.max(Math.hypot(second.x - first.x, second.y - first.y), 1),
                slots,
                fromEnd,
                anchorFraction: clamp(
                  ((first.x + second.x) / 2 - rect.left) /
                    Math.max(geometry?.plotWidth ?? rect.width, 1),
                  0,
                  1,
                ),
              };
              dragRef.current = null;
              setCross(null);
            } else {
              dragRef.current = { x: event.clientX, fromEnd };
              if (tool === "cross") {
                setCross({ x: event.clientX - rect.left, y: event.clientY - rect.top });
              }
            }
            return;
          }
          if (tool !== "cross") return;
          dragRef.current = { x: event.clientX, fromEnd };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (chrome === "phone") {
            const pointers = phonePointersRef.current;
            if (pointers.has(event.pointerId)) {
              pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
            }
            const pinch = pinchRef.current;
            if (pinch && pointers.size >= 2) {
              const [first, second] = Array.from(pointers.values());
              const distance = Math.max(Math.hypot(second.x - first.x, second.y - first.y), 1);
              const nextSlots = clamp(
                Math.round(pinch.slots * (pinch.distance / distance)),
                20,
                420,
              );
              const maxFrom = Math.max(0, bars.length - 8);
              const nextFrom = clamp(
                Math.round(pinch.fromEnd + (pinch.slots - nextSlots) * (1 - pinch.anchorFraction)),
                0,
                maxFrom,
              );
              setSlots(nextSlots);
              setFromEnd(nextFrom);
              return;
            }
          }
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
          const wasPinching = chrome === "phone" ? finishPhonePointer(event.pointerId) : false;
          if (chrome !== "phone") dragRef.current = null;
          if (wasPinching) {
            setCross(null);
            return;
          }
          if (tool !== "hline" || !spec) return;
          if (drag && Math.abs(event.clientX - drag.x) > 4) return;
          const geo = geoRef.current;
          if (!geo) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const y = event.clientY - rect.top;
          if (y < geo.main.top || y > geo.main.top + geo.main.height) return;
          addHLine(symbol, priceAtY(y, geo.main));
        }}
        onPointerCancel={(event) => {
          if (chrome === "phone") finishPhonePointer(event.pointerId);
          else dragRef.current = null;
          setCross(null);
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
            Historical data unavailable; showing generated bars.
          </p>
        ) : null}
        {chrome === "phone" && spec ? (
          <button
            type="button"
            className="absolute left-2 top-2 z-10 text-left leading-tight text-[#202020]"
            onPointerDown={(event) => event.stopPropagation()}
            onPointerUp={(event) => event.stopPropagation()}
            onClick={onOpenSymbols}
          >
            <p className="flex items-baseline gap-1 text-base">
              <span className="font-semibold text-[#2878b9]">
                {symbol}.{spec.category === "crypto" ? "s" : "m"}
              </span>
              <span className="text-xs text-[#2878b9]">▾</span>
              <span className="text-base text-[#202020]">{timeframe}</span>
            </p>
            <p className="mt-1 text-base">{spec.description}</p>
          </button>
        ) : null}
        {chrome === "phone" ? (
          <span
            className="pointer-events-none absolute bottom-5 right-3 z-10 text-lg leading-none tracking-[0.15em] text-[#202020]"
            aria-hidden="true"
          >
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
        {chrome === "phone" && radialMenuOpen ? (
          <PhoneRadialMenu
            onPeriod={(period) => {
              setTimeframe(period);
              onRadialMenuClose?.();
            }}
            onClose={() => onRadialMenuClose?.()}
            onCrosshair={() => {
              setTool("cross");
              onRadialMenuClose?.();
            }}
            onHLine={() => {
              setTool("hline");
              onRadialMenuClose?.();
            }}
            onIndicator={() => {
              toggleIndicator("ema");
              onRadialMenuClose?.();
            }}
            onFit={() => {
              requestChart("fit");
              onRadialMenuClose?.();
            }}
          />
        ) : null}
      </div>
    </section>
  );
}
