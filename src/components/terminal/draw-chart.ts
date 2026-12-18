import { bollinger, ema, formatBarTime, formatPrice, macd, rsi, sma } from "@/lib/terminal/math";
import type { Bar, ChartType, Indicators, Side, Timeframe } from "@/lib/terminal/types";

export type Pane = {
  id: "main" | "rsi" | "macd";
  top: number;
  height: number;
  min: number;
  max: number;
};

export type ChartGeometry = {
  plotWidth: number;
  slot: number;
  start: number;
  slots: number;
  main: Pane;
};

export type Rect = { x: number; y: number; w: number; h: number; up: boolean };
export type HLineMark = { y: number; label: string };
export type GridH = { y: number; label: string };
export type GridV = { x: number; label: string };
export type TradeEntryLine = { price: number; side: Side; volume: number };
export type TradeLineMark = { y: number; label: string; priceLabel: string; side: Side };

export type ChartScene = {
  width: number;
  height: number;
  plotWidth: number;
  plotBottom: number;
  geometry: ChartGeometry;
  watermark: string;
  hGrid: GridH[];
  vGrid: GridV[];
  volumes: Rect[];
  candles: Array<Rect & { yHigh: number; yLow: number; cx: number }>;
  tradeLines: TradeLineMark[];
  line: string | null;
  sma: string | null;
  ema: string | null;
  bbArea: string | null;
  bbUpper: string | null;
  bbLower: string | null;
  hlines: HLineMark[];
  last: { y: number; label: string; up: boolean } | null;
  ohlc: { text: string; up: boolean } | null;
  cross: { x: number; y: number; label: string } | null;
  rsi: { top: number; height: number; line: string; y30: number; y70: number } | null;
  macdPane: {
    top: number;
    height: number;
    zero: number;
    hist: Rect[];
    macd: string;
    signal: string;
  } | null;
};

const AXIS_W = 76;
const TIME_H = 22;
const RIGHT_SPACE = 3;

function yOf(price: number, pane: Pane): number {
  const span = pane.max - pane.min || 1;
  return pane.top + pane.height - ((price - pane.min) / span) * pane.height;
}

function niceStep(range: number, lines: number, phone = false): number {
  const rough = Math.max(range / lines, 1e-12);
  const pow = 10 ** Math.floor(Math.log10(rough));
  const err = rough / pow;
  const nice =
    err >= 7.5 ? 10 : phone && err >= 5.5 ? 5 : phone && err >= 2.5 ? 3 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1;
  return nice * pow;
}

function pathOf(
  series: Array<number | null> | null | undefined,
  start: number,
  slots: number,
  slot: number,
  pane: Pane,
): string | null {
  if (!series) return null;
  let d = "";
  let started = false;
  for (let i = 0; i < slots; i++) {
    const idx = start + i;
    const value = series[idx];
    if (idx < 0 || value == null) {
      started = false;
      continue;
    }
    const x = (i * slot + slot / 2).toFixed(1);
    const y = yOf(value, pane).toFixed(1);
    d += `${started ? "L" : "M"}${x},${y}`;
    started = true;
  }
  return d || null;
}

function heikinAshi(bars: Bar[]): Bar[] {
  const out: Bar[] = [];
  let prevOpen = bars[0]?.open ?? 0;
  let prevClose = bars[0]?.close ?? 0;
  for (const bar of bars) {
    const close = (bar.open + bar.high + bar.low + bar.close) / 4;
    const open = (prevOpen + prevClose) / 2;
    out.push({
      ...bar,
      open,
      close,
      high: Math.max(bar.high, open, close),
      low: Math.min(bar.low, open, close),
    });
    prevOpen = open;
    prevClose = close;
  }
  return out;
}

export function buildChartScene(args: {
  width: number;
  height: number;
  bars: Bar[];
  slots: number;
  fromEnd: number;
  digits: number;
  chartType: ChartType;
  indicators: Indicators;
  hlines: number[];
  tradeLines?: TradeEntryLine[];
  cross: { x: number; y: number } | null;
  timeframe: Timeframe;
  symbol: string;
  axisWidth?: number;
  priceLines?: number;
  phone?: boolean;
}): ChartScene | null {
  const { width, height, digits, indicators, chartType } = args;
  const bars = chartType === "ha" ? heikinAshi(args.bars) : args.bars;
  if (width < 40 || height < 40 || bars.length < 2) return null;

  const slots = Math.max(20, Math.min(args.slots, 500));
  const fromEnd = Math.max(0, args.fromEnd);
  const virtualEnd = bars.length + RIGHT_SPACE - fromEnd;
  const start = Math.max(0, virtualEnd - slots);
  const plotWidth = Math.max(10, width - (args.axisWidth ?? AXIS_W));
  const plotBottom = height - TIME_H;
  const slot = plotWidth / slots;

  const showRsi = indicators.rsi;
  const showMacd = indicators.macd;
  const indiCount = (showRsi ? 1 : 0) + (showMacd ? 1 : 0);
  const indiH = indiCount === 0 ? 0 : Math.max(48, Math.round(plotBottom * (indiCount === 1 ? 0.26 : 0.2)));
  const mainH = Math.max(40, plotBottom - indiH * indiCount);

  const closes = bars.map((bar) => bar.close);
  const smaLine = indicators.sma ? sma(closes, 20) : null;
  const emaLine = indicators.ema ? ema(closes, 50) : null;
  const bands = indicators.bb ? bollinger(closes, 20, 2) : null;
  const rsiLine = showRsi ? rsi(closes, 14) : null;
  const macdPack = showMacd ? macd(closes) : null;

  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < slots; i++) {
    const idx = start + i;
    if (idx < 0 || idx >= bars.length) continue;
    const bar = bars[idx];
    min = Math.min(min, bar.low);
    max = Math.max(max, bar.high);
    for (const series of [smaLine, emaLine, bands?.upper, bands?.lower]) {
      const value = series?.[idx];
      if (value == null) continue;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  for (const trade of args.tradeLines ?? []) {
    if (!Number.isFinite(trade.price)) continue;
    min = Math.min(min, trade.price);
    max = Math.max(max, trade.price);
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  const pad = (max - min) * (args.phone ? 0.01 : 0.08) || Math.abs(max) * 0.002 || 0.0001;
  min -= pad;
  max += pad;
  const main: Pane = { id: "main", top: 0, height: mainH, min, max };

  const panes: Pane[] = [main];
  let cursor = mainH;
  if (showRsi) {
    panes.push({ id: "rsi", top: cursor, height: indiH, min: 0, max: 100 });
    cursor += indiH;
  }
  let macdPaneGeom: Pane | null = null;
  if (showMacd && macdPack) {
    let lo = 0;
    let hi = 0;
    for (let i = 0; i < slots; i++) {
      const idx = start + i;
      if (idx < 0 || idx >= bars.length) continue;
      for (const series of [macdPack.macd, macdPack.signal, macdPack.hist]) {
        const value = series[idx];
        if (value == null) continue;
        lo = Math.min(lo, value);
        hi = Math.max(hi, value);
      }
    }
    const spanPad = (hi - lo) * 0.15 || 0.00001;
    macdPaneGeom = { id: "macd", top: cursor, height: indiH, min: lo - spanPad, max: hi + spanPad };
    panes.push(macdPaneGeom);
  }

  const hGrid: GridH[] = [];
  const step = niceStep(max - min, args.priceLines ?? 5, args.phone);
  for (let price = Math.ceil(min / step) * step; price <= max; price += step) {
    hGrid.push({ y: yOf(price, main), label: formatPrice(price, digits) });
  }

  const labelEvery = Math.max(1, Math.round(88 / slot));
  const intraday = args.timeframe !== "D1" && args.timeframe !== "W1" && args.timeframe !== "MN";
  const vGrid: GridV[] = [];
  for (let i = 0; i < slots; i++) {
    const idx = start + i;
    if (idx < 0 || idx >= bars.length || idx % labelEvery !== 0) continue;
    vGrid.push({
      x: i * slot + slot / 2,
      label: formatBarTime(bars[idx].time, intraday),
    });
  }

  let volMax = 1;
  for (let i = 0; i < slots; i++) {
    const idx = start + i;
    if (idx >= 0 && idx < bars.length) volMax = Math.max(volMax, bars[idx].volume);
  }
  const volH = mainH * 0.18;
  const volumes: Rect[] = [];
  const candles: ChartScene["candles"] = [];
  const bodyW = Math.max(1, slot * (args.phone ? 0.78 : 0.68));
  for (let i = 0; i < slots; i++) {
    const idx = start + i;
    if (idx < 0 || idx >= bars.length) continue;
    const bar = bars[idx];
    const up = bar.close >= bar.open;
    const vh = (bar.volume / volMax) * volH;
    volumes.push({
      x: i * slot + slot * 0.2,
      y: main.top + mainH - vh,
      w: Math.max(1, slot * 0.6),
      h: vh,
      up,
    });
    const yOpen = yOf(bar.open, main);
    const yClose = yOf(bar.close, main);
    candles.push({
      x: i * slot + slot / 2 - bodyW / 2,
      y: Math.min(yOpen, yClose),
      w: bodyW,
      h: Math.max(1, Math.abs(yClose - yOpen)),
      up,
      yHigh: yOf(bar.high, main),
      yLow: yOf(bar.low, main),
      cx: i * slot + slot / 2,
    });
  }

  let bbArea: string | null = null;
  if (bands) {
    let d = "";
    let started = false;
    for (let i = 0; i < slots; i++) {
      const idx = start + i;
      const value = bands.upper[idx];
      if (idx < 0 || value == null) continue;
      const x = (i * slot + slot / 2).toFixed(1);
      const y = yOf(value, main).toFixed(1);
      d += `${started ? "L" : "M"}${x},${y}`;
      started = true;
    }
    for (let i = slots - 1; i >= 0; i--) {
      const idx = start + i;
      const value = bands.lower[idx];
      if (idx < 0 || value == null) continue;
      d += `L${(i * slot + slot / 2).toFixed(1)},${yOf(value, main).toFixed(1)}`;
    }
    if (d) bbArea = `${d}Z`;
  }

  const hlines = args.hlines.map((price) => ({ y: yOf(price, main), label: formatPrice(price, digits) }));

  const lastBar = bars[bars.length - 1];
  const lastIdx = bars.length - 1;
  const last =
    lastBar && lastIdx >= start && lastIdx < start + slots
      ? { y: yOf(lastBar.close, main), label: formatPrice(lastBar.close, digits), up: lastBar.close >= lastBar.open }
      : null;

  let hover: Bar | null = lastBar ?? null;
  let cross: ChartScene["cross"] = null;
  if (args.cross && slot > 0) {
    const i = Math.floor(args.cross.x / slot);
    const idx = start + i;
    if (idx >= 0 && idx < bars.length) hover = bars[idx];
    const x = Math.min(plotWidth, Math.max(0, args.cross.x));
    const y = Math.min(height, Math.max(0, args.cross.y));
    const pane = panes.find((item) => y >= item.top && y <= item.top + item.height) ?? main;
    const span = pane.max - pane.min || 1;
    const value = pane.max - ((y - pane.top) / Math.max(pane.height, 1)) * span;
    cross = { x, y, label: pane.id === "main" ? formatPrice(value, digits) : value.toFixed(2) };
  }

  const ohlc = hover
    ? {
        up: hover.close >= hover.open,
        text: `O ${formatPrice(hover.open, digits)}  H ${formatPrice(hover.high, digits)}  L ${formatPrice(hover.low, digits)}  C ${formatPrice(hover.close, digits)}`,
      }
    : null;

  const rsiPane = panes.find((pane) => pane.id === "rsi");
  const rsiView =
    rsiPane && rsiLine
      ? {
          top: rsiPane.top,
          height: rsiPane.height,
          line: pathOf(rsiLine, start, slots, slot, rsiPane) ?? "",
          y30: yOf(30, rsiPane),
          y70: yOf(70, rsiPane),
        }
      : null;

  let macdPane: ChartScene["macdPane"] = null;
  if (macdPaneGeom && macdPack) {
    const zero = yOf(0, macdPaneGeom);
    const hist: Rect[] = [];
    for (let i = 0; i < slots; i++) {
      const idx = start + i;
      const value = macdPack.hist[idx];
      if (idx < 0 || value == null) continue;
      const y = yOf(value, macdPaneGeom);
      hist.push({
        x: i * slot + slot * 0.25,
        y: Math.min(y, zero),
        w: Math.max(1, slot * 0.5),
        h: Math.max(1, Math.abs(zero - y)),
        up: value >= 0,
      });
    }
    macdPane = {
      top: macdPaneGeom.top,
      height: macdPaneGeom.height,
      zero,
      hist,
      macd: pathOf(macdPack.macd, start, slots, slot, macdPaneGeom) ?? "",
      signal: pathOf(macdPack.signal, start, slots, slot, macdPaneGeom) ?? "",
    };
  }

  return {
    width,
    height,
    plotWidth,
    plotBottom,
    geometry: { plotWidth, slot, start, slots, main },
    watermark: args.symbol,
    hGrid,
    vGrid,
    volumes,
    candles,
    tradeLines: (args.tradeLines ?? [])
      .filter((trade) => Number.isFinite(trade.price) && Number.isFinite(trade.volume))
      .map((trade) => ({
        y: yOf(trade.price, main),
        label: `${trade.side.toUpperCase()} ${trade.volume}`,
        priceLabel: formatPrice(trade.price, digits),
        side: trade.side,
      })),
    line: chartType === "line" ? pathOf(closes.map((value) => value), start, slots, slot, main) : null,
    sma: pathOf(smaLine, start, slots, slot, main),
    ema: pathOf(emaLine, start, slots, slot, main),
    bbArea,
    bbUpper: pathOf(bands?.upper, start, slots, slot, main),
    bbLower: pathOf(bands?.lower, start, slots, slot, main),
    hlines,
    last,
    ohlc,
    cross,
    rsi: rsiView,
    macdPane,
  };
}

export function priceAtY(y: number, pane: Pane): number {
  const span = pane.max - pane.min || 1;
  return pane.max - ((y - pane.top) / pane.height) * span;
}

export type ChartColors = {
  bg: string;
  grid: string;
  axis: string;
  ink: string;
  mute: string;
  faint: string;
  up: string;
  down: string;
  accent: string;
};

export function readChartColors(el: Element): ChartColors {
  const style = getComputedStyle(el);
  const pick = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    bg: pick("--color-chart", "#0d131b"),
    grid: pick("--color-grid", "#1a2432"),
    axis: pick("--color-axis", "#101820"),
    ink: pick("--color-ink", "#d5dee8"),
    mute: pick("--color-mute", "#8b9aab"),
    faint: pick("--color-faint", "#5c6d80"),
    up: pick("--color-up", "#2fbf7a"),
    down: pick("--color-down", "#e2544a"),
    accent: pick("--color-accent", "#3d8fd6"),
  };
}

function tracePath(ctx: CanvasRenderingContext2D, d: string) {
  ctx.beginPath();
  const re = /([MLZ])([^MLZ]*)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(d))) {
    if (match[1] === "Z") {
      ctx.closePath();
      continue;
    }
    const [x, y] = match[2].split(",").map(Number);
    if (match[1] === "M") ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
}

function strokePath(ctx: CanvasRenderingContext2D, d: string, color: string, width: number) {
  tracePath(ctx, d);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function fillPath(ctx: CanvasRenderingContext2D, d: string, color: string) {
  tracePath(ctx, d);
  ctx.fillStyle = color;
  ctx.fill();
}

function paintLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  align: CanvasTextAlign,
  baseline: CanvasTextBaseline,
) {
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(text, x, y);
}

export function drawChart(args: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  bars: Bar[];
  slots: number;
  fromEnd: number;
  digits: number;
  chartType: ChartType;
  indicators: Indicators;
  hlines: number[];
  cross: { x: number; y: number } | null;
  colors: ChartColors;
  timeframe: Timeframe;
  symbol: string;
  showVolume?: boolean;
  showOhlc?: boolean;
  axisWidth?: number;
  priceLines?: number;
  phone?: boolean;
  quoteBid?: number;
  quoteAsk?: number;
  tradeLines?: TradeEntryLine[];
}): ChartGeometry | null {
  const { ctx, width, height, colors, chartType } = args;
  const pixelRatio = Math.max(ctx.getTransform().a || 1, 1);
  const snapPixel = (value: number) => Math.round(value * pixelRatio) / pixelRatio;
  const snapStroke = (value: number) => (Math.floor(value * pixelRatio) + 0.5) / pixelRatio;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, width, height);

  const scene = buildChartScene(args);
  if (!scene) return null;

  ctx.fillStyle = colors.axis;
  ctx.fillRect(scene.plotWidth, 0, Math.max(0, width - scene.plotWidth), height);
  ctx.fillRect(0, scene.plotBottom, scene.plotWidth, Math.max(0, height - scene.plotBottom));

  const axisFont = args.phone
    ? "12px Roboto, Arial, sans-serif"
    : "11px 'IBM Plex Mono', ui-monospace, monospace";
  const axisText = args.phone ? colors.ink : colors.faint;
  ctx.font = axisFont;
  ctx.lineWidth = args.phone ? 1 / pixelRatio : 1;
  ctx.strokeStyle = colors.grid;
  for (const line of scene.hGrid) {
    ctx.beginPath();
    ctx.moveTo(
      0,
      args.phone ? snapStroke(line.y) : Math.round(line.y) + 0.5,
    );
    ctx.lineTo(
      scene.plotWidth,
      args.phone ? snapStroke(line.y) : Math.round(line.y) + 0.5,
    );
    ctx.stroke();
    paintLabel(ctx, line.label, scene.plotWidth + 6, line.y, axisText, "left", "middle");
  }
  for (const line of scene.vGrid) {
    if (!args.phone) {
      ctx.beginPath();
      ctx.moveTo(Math.round(line.x) + 0.5, 0);
      ctx.lineTo(Math.round(line.x) + 0.5, scene.plotBottom);
      ctx.stroke();
    }
    paintLabel(ctx, line.label, line.x, scene.plotBottom + 5, axisText, "center", "top");
  }

  if (args.showVolume !== false) {
    ctx.save();
    ctx.globalAlpha = 0.22;
    for (const bar of scene.volumes) {
      ctx.fillStyle = bar.up ? colors.up : colors.down;
      ctx.fillRect(bar.x, bar.y, bar.w, bar.h);
    }
    ctx.restore();
  }

  if (scene.bbArea) {
    ctx.save();
    ctx.globalAlpha = 0.1;
    fillPath(ctx, scene.bbArea, colors.accent);
    ctx.restore();
  }
  if (scene.bbUpper) strokePath(ctx, scene.bbUpper, colors.accent, 1);
  if (scene.bbLower) strokePath(ctx, scene.bbLower, colors.accent, 1);
  if (scene.sma) strokePath(ctx, scene.sma, "#d7b15a", 1.25);
  if (scene.ema) strokePath(ctx, scene.ema, colors.accent, 1.25);

  if (chartType === "line" && scene.line) {
    strokePath(ctx, scene.line, colors.ink, 1.6);
  } else if (chartType === "bar") {
    ctx.lineWidth = args.phone ? 1 / pixelRatio : 1.25;
    for (const candle of scene.candles) {
      ctx.strokeStyle = candle.up ? colors.up : colors.down;
      const x = args.phone ? snapStroke(candle.cx) : candle.cx;
      const yHigh = args.phone ? snapPixel(candle.yHigh) : candle.yHigh;
      const yLow = args.phone ? snapPixel(candle.yLow) : candle.yLow;
      const closeY = candle.up ? candle.y : candle.y + candle.h;
      const openY = candle.up ? candle.y + candle.h : candle.y;
      const yClose = args.phone ? snapStroke(closeY) : closeY;
      const yOpen = args.phone ? snapStroke(openY) : openY;
      const tick = Math.max(2, candle.w * 0.45);
      ctx.beginPath();
      ctx.moveTo(x, yHigh);
      ctx.lineTo(x, yLow);
      ctx.moveTo(args.phone ? snapPixel(x - tick) : x - tick, yOpen);
      ctx.lineTo(x, yOpen);
      ctx.moveTo(x, yClose);
      ctx.lineTo(args.phone ? snapPixel(x + tick) : x + tick, yClose);
      ctx.stroke();
    }
  } else {
    ctx.lineWidth = args.phone ? 1 / pixelRatio : 1;
    for (const candle of scene.candles) {
      ctx.strokeStyle = candle.up ? colors.up : colors.down;
      const x = args.phone ? snapStroke(candle.cx) : candle.cx;
      const yHigh = args.phone ? snapPixel(candle.yHigh) : candle.yHigh;
      const yLow = args.phone ? snapPixel(candle.yLow) : candle.yLow;
      ctx.beginPath();
      ctx.moveTo(x, yHigh);
      ctx.lineTo(x, yLow);
      ctx.stroke();
      ctx.fillStyle = candle.up ? colors.up : colors.down;
      const left = args.phone ? snapPixel(candle.x) : candle.x;
      const right = args.phone ? snapPixel(candle.x + candle.w) : candle.x + candle.w;
      const top = args.phone ? snapPixel(candle.y) : candle.y;
      const bottom = args.phone ? snapPixel(candle.y + candle.h) : candle.y + candle.h;
      ctx.fillRect(
        left,
        top,
        Math.max(1 / pixelRatio, right - left),
        Math.max(1 / pixelRatio, bottom - top),
      );
    }
  }

  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1;
  for (const line of scene.hlines) {
    ctx.strokeStyle = colors.accent;
    ctx.beginPath();
    ctx.moveTo(0, line.y);
    ctx.lineTo(scene.plotWidth, line.y);
    ctx.stroke();
    ctx.setLineDash([]);
    paintLabel(ctx, line.label, scene.plotWidth + 6, line.y, colors.accent, "left", "middle");
    ctx.setLineDash([4, 3]);
  }
  ctx.setLineDash([]);

  if (args.quoteBid !== undefined && args.quoteAsk !== undefined) {
    const pane = scene.geometry.main;
    const yForPrice = (price: number) =>
      pane.top + pane.height - ((price - pane.min) / (pane.max - pane.min || 1)) * pane.height;
    const paintQuote = (price: number, color: string) => {
      const y = yForPrice(price);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(y) + 0.5);
      ctx.lineTo(scene.plotWidth, Math.round(y) + 0.5);
      ctx.stroke();
      if (!args.phone || price === args.quoteBid) {
        ctx.fillStyle = color;
        ctx.fillRect(scene.plotWidth, y - 8, Math.max(0, width - scene.plotWidth), 16);
        paintLabel(ctx, price.toFixed(args.digits), scene.plotWidth + 4, y, "#ffffff", "left", "middle");
      }
    };
    paintQuote(args.quoteAsk, "#d9565e");
    paintQuote(args.quoteBid, "#319b91");
  } else if (scene.last) {
    const tagH = 16;
    ctx.fillStyle = scene.last.up ? colors.up : colors.down;
    ctx.fillRect(scene.plotWidth, scene.last.y - tagH / 2, Math.max(0, width - scene.plotWidth), tagH);
    paintLabel(
      ctx,
      scene.last.label,
      scene.plotWidth + 6,
      scene.last.y,
      scene.last.up ? "#062117" : "#2a0c0a",
      "left",
      "middle",
    );
  }

  for (const trade of scene.tradeLines) {
    const color = trade.side === "buy" ? colors.accent : colors.down;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(0, Math.round(trade.y) + 0.5);
    ctx.lineTo(scene.plotWidth, Math.round(trade.y) + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = args.phone
      ? "14px Roboto, Arial, sans-serif"
      : "11px 'IBM Plex Mono', ui-monospace, monospace";
    paintLabel(ctx, trade.label, 8, trade.y - 5, color, "left", "bottom");
    ctx.fillStyle = color;
    ctx.fillRect(scene.plotWidth, trade.y - 9, Math.max(0, width - scene.plotWidth), 18);
    paintLabel(ctx, trade.priceLabel, scene.plotWidth + 4, trade.y, "#ffffff", "left", "middle");
  }

  const paintPane = (top: number, height: number) => {
    ctx.fillStyle = colors.axis;
    ctx.fillRect(0, top, scene.plotWidth, 1);
    ctx.fillRect(scene.plotWidth, top, Math.max(0, width - scene.plotWidth), height);
  };

  if (scene.rsi) {
    paintPane(scene.rsi.top, scene.rsi.height);
    ctx.strokeStyle = colors.grid;
    ctx.setLineDash([3, 3]);
    for (const y of [scene.rsi.y30, scene.rsi.y70]) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(scene.plotWidth, y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    if (scene.rsi.line) strokePath(ctx, scene.rsi.line, colors.accent, 1.25);
    paintLabel(ctx, "RSI", 8, scene.rsi.top + 10, colors.mute, "left", "middle");
  }

  if (scene.macdPane) {
    paintPane(scene.macdPane.top, scene.macdPane.height);
    ctx.strokeStyle = colors.grid;
    ctx.beginPath();
    ctx.moveTo(0, scene.macdPane.zero);
    ctx.lineTo(scene.plotWidth, scene.macdPane.zero);
    ctx.stroke();
    for (const bar of scene.macdPane.hist) {
      ctx.fillStyle = bar.up ? colors.up : colors.down;
      ctx.globalAlpha = 0.7;
      ctx.fillRect(bar.x, bar.y, bar.w, bar.h);
      ctx.globalAlpha = 1;
    }
    if (scene.macdPane.macd) strokePath(ctx, scene.macdPane.macd, colors.ink, 1.2);
    if (scene.macdPane.signal) strokePath(ctx, scene.macdPane.signal, "#d7b15a", 1.2);
    paintLabel(ctx, "MACD", 8, scene.macdPane.top + 10, colors.mute, "left", "middle");
  }

  if (!args.phone) {
    ctx.font = "600 22px 'IBM Plex Sans', sans-serif";
    ctx.globalAlpha = 0.18;
    paintLabel(ctx, scene.watermark, 14, 16, colors.ink, "left", "top");
    ctx.globalAlpha = 1;
  }

  if (args.showOhlc !== false && scene.ohlc) {
    ctx.font = axisFont;
    paintLabel(ctx, scene.ohlc.text, 14, 42, scene.ohlc.up ? colors.up : colors.down, "left", "top");
  }

  if (scene.cross) {
    ctx.strokeStyle = colors.mute;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(scene.cross.x, 0);
    ctx.lineTo(scene.cross.x, height);
    ctx.moveTo(0, scene.cross.y);
    ctx.lineTo(scene.plotWidth, scene.cross.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = axisFont;
    const labelW = ctx.measureText(scene.cross.label).width + 10;
    ctx.fillStyle = colors.ink;
    ctx.fillRect(scene.plotWidth, scene.cross.y - 8, Math.min(labelW, width - scene.plotWidth), 16);
    paintLabel(ctx, scene.cross.label, scene.plotWidth + 5, scene.cross.y, colors.bg, "left", "middle");
  }

  return scene.geometry;
}
