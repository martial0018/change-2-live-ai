import { useEffect } from "react";
import { market } from "@/lib/terminal/engine";
import { SYMBOLS } from "@/lib/terminal/symbols";
import { TERMINAL_STORAGE_KEY, useTerminal } from "@/lib/terminal/store";
import type { Quote } from "@/lib/terminal/types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseLiveQuotesPayload(payload: unknown): {
  quotes: Partial<Record<string, Quote>>;
  unavailable: string[];
  error: string | null;
} {
  if (!isRecord(payload) || payload.source !== "Biquote") {
    throw new Error("The live quotes service returned an invalid response.");
  }
  if (payload.connected !== true) {
    const message =
      typeof payload.error === "string"
        ? payload.error
        : "The live quotes service is disconnected.";
    throw new Error(message);
  }
  if (!isRecord(payload.quotes)) {
    throw new Error("The live quotes service did not return quote data.");
  }
  const quotes: Partial<Record<string, Quote>> = {};
  const unavailable = new Set(
    Array.isArray(payload.unavailable)
      ? payload.unavailable.filter((symbol): symbol is string => typeof symbol === "string")
      : [],
  );
  for (const { id } of SYMBOLS) {
    const value = payload.quotes[id];
    if (
      !isRecord(value) ||
      typeof value.bid !== "number" ||
      typeof value.ask !== "number" ||
      typeof value.time !== "number" ||
      !Number.isFinite(value.bid) ||
      !Number.isFinite(value.ask) ||
      !Number.isFinite(value.time) ||
      value.bid <= 0 ||
      value.ask < value.bid ||
      value.time <= 0
    ) {
      unavailable.add(id);
      continue;
    }
    const dayChangePercent = value.dayChangePercent;
    const high = value.high;
    const low = value.low;
    if (
      dayChangePercent !== undefined &&
      (typeof dayChangePercent !== "number" ||
        !Number.isFinite(dayChangePercent) ||
        dayChangePercent <= -100)
    ) {
      unavailable.add(id);
      continue;
    }
    quotes[id] = {
      bid: value.bid,
      ask: value.ask,
      time: value.time,
      ...(typeof dayChangePercent === "number" ? { dayChangePercent } : {}),
      ...(typeof high === "number" &&
      Number.isFinite(high) &&
      typeof low === "number" &&
      Number.isFinite(low) &&
      high >= value.ask &&
      low <= value.bid &&
      low > 0
        ? { high, low }
        : {}),
    };
    unavailable.delete(id);
  }

  return {
    quotes,
    unavailable: [...unavailable],
    error: typeof payload.error === "string" ? payload.error : null,
  };
}

export function MarketRuntime() {
  useEffect(() => {
    const syncPersistedState = (event: StorageEvent) => {
      if (event.key === TERMINAL_STORAGE_KEY) {
        void useTerminal.persist.rehydrate();
      }
    };
    window.addEventListener("storage", syncPersistedState);
    return () => window.removeEventListener("storage", syncPersistedState);
  }, []);

  useEffect(() => {
    let cancel = false;
    void (async () => {
      await useTerminal.persist.rehydrate();
      if (cancel) return;
      const state = useTerminal.getState();
      market.seedFromOpenPositions(state.positions);
      state.markHydrated();
      market.setAfterTick((quotes) => {
        useTerminal.getState().onQuotes(quotes);
      });
      market.ensure(state.symbol, state.timeframe);
      market.start();
    })();
    return () => {
      cancel = true;
      market.setAfterTick(null);
      market.stop();
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    let inFlight = false;
    let retryDelay = 1000;
    let timeout: number | null = null;
    const controller = new AbortController();
    const pollBiquote = async () => {
      if (disposed || inFlight) return;
      inFlight = true;
      try {
        const response = await fetch("/api/quotes", {
          cache: "no-store",
          signal: controller.signal,
        });
        const payload: unknown = await response.json();
        if (!response.ok) {
          const message =
            isRecord(payload) && typeof payload.error === "string"
              ? payload.error
              : `The live quotes service returned HTTP ${response.status}.`;
          throw new Error(message);
        }
        const parsed = parseLiveQuotesPayload(payload);
        if (!disposed) {
          market.applyBiquoteQuotes(parsed.quotes, parsed.unavailable, parsed.error);
          retryDelay = 1000;
        }
      } catch (error) {
        if (!disposed) {
          market.reportFeedError(
            error instanceof Error ? error.message : "Unable to read live quotes.",
          );
          retryDelay = Math.min(retryDelay * 2, 10_000);
        }
      } finally {
        inFlight = false;
        if (!disposed) timeout = window.setTimeout(() => void pollBiquote(), retryDelay);
      }
    };

    void pollBiquote();
    return () => {
      disposed = true;
      if (timeout !== null) window.clearTimeout(timeout);
      controller.abort();
    };
  }, []);

  return null;
}
