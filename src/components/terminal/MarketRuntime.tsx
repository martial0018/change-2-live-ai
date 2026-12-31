import { useEffect } from "react";
import type { HubConnection } from "@microsoft/signalr";
import { authEnabled } from "@/lib/auth/client";
import { market } from "@/lib/terminal/engine";
import { parseBiquoteStreamTick } from "@/lib/terminal/biquote";
import { isFreshLiveQuote } from "@/lib/terminal/live-execution";
import { MARKET_PRICE_TICK_INTERVAL_MS } from "@/lib/terminal/market-timing";
import {
  saveCompanionPaperAccount,
  saveSharedPaperAccount,
  syncCompanionPaperAccount,
  syncSharedPaperAccount,
} from "@/lib/terminal/shared-account.functions";
import {
  getCompanionCredential,
  INVALID_COMPANION_CREDENTIAL,
} from "@/lib/terminal/companion-auth";
import { selectSharedPaperAccount, type SharedPaperAccount } from "@/lib/terminal/shared-account";
import { SYMBOLS } from "@/lib/terminal/symbols";
import { TERMINAL_STORAGE_KEY, useTerminal } from "@/lib/terminal/store";
import type { Quote } from "@/lib/terminal/types";

type MarketRuntimeSource = "meridian" | "fbs" | "vantex";

const IDLE_SYNC_POLL_MS = 1000;
const RUNNING_BOT_SYNC_POLL_MS = MARKET_PRICE_TICK_INTERVAL_MS;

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

export function MarketRuntime({ source = "meridian" }: { source?: MarketRuntimeSource }) {
  const hydrated = useTerminal((state) => state.hydrated);
  const botRunning = useTerminal((state) => state.vantexBot.running);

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
    if (!hydrated || (source === "vantex" && !authEnabled)) return;
    const credential = source === "vantex" ? null : getCompanionCredential(source);
    if (source !== "vantex" && !credential) return;

    let disposed = false;
    let revision = 0;
    let initialized = false;
    let applyingRemote = false;
    let saving = false;
    let polling = false;
    let retryDelay = 1500;
    let saveTimer: number | null = null;
    let unsubscribe: (() => void) | null = null;
    let pendingSnapshot: SharedPaperAccount | null = null;
    let lastSavedSnapshot = "";

    const captureSnapshot = () => selectSharedPaperAccount(useTerminal.getState());
    const quotesForSync = () => {
      if (market.feedStatus.source !== "Biquote" || !market.feedStatus.connected) {
        return null;
      }
      const quotes: Record<string, Quote> = {};
      for (const { id } of SYMBOLS) {
        const quote = market.quotes[id];
        if (isFreshLiveQuote(id, quote, market.feedStatus)) {
          quotes[id] = quote;
        }
      }
      return quotes;
    };
    const syncAccount = () => {
      const quotes = quotesForSync();
      return source === "vantex"
        ? syncSharedPaperAccount({ data: { quotes } })
        : syncCompanionPaperAccount({
            data: { app: source, credential, quotes },
          });
    };
    const saveAccount = (expectedRevision: number, account: SharedPaperAccount) =>
      source === "vantex"
        ? saveSharedPaperAccount({ data: { expectedRevision, account } })
        : saveCompanionPaperAccount({
            data: { app: source, credential, expectedRevision, account },
          });
    const notifyInvalidCredential = (error: unknown) => {
      if (
        source !== "vantex" &&
        error instanceof Error &&
        error.message === INVALID_COMPANION_CREDENTIAL
      ) {
        window.dispatchEvent(new Event(`companion-auth-invalid:${source}`));
      }
    };

    const applyRemote = (account: SharedPaperAccount, nextRevision: number) => {
      if (saveTimer !== null) window.clearTimeout(saveTimer);
      saveTimer = null;
      pendingSnapshot = null;
      applyingRemote = true;
      useTerminal.setState(account);
      market.seedFromOpenPositions(account.positions);
      applyingRemote = false;
      revision = nextRevision;
      lastSavedSnapshot = JSON.stringify(account);
      initialized = true;
    };

    const scheduleSave = (delay = 350) => {
      if (saveTimer !== null) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        saveTimer = null;
        void savePendingSnapshot();
      }, delay);
    };

    const savePendingSnapshot = async () => {
      if (disposed || !initialized || saving || !pendingSnapshot) return;
      const account = pendingSnapshot;
      pendingSnapshot = null;
      const fingerprint = JSON.stringify(account);
      saving = true;
      try {
        const result = await saveAccount(revision, account);
        if (disposed) return;
        if (result.status === "conflict") {
          applyRemote(result.account, result.revision);
          return;
        }
        revision = result.revision;
        lastSavedSnapshot = fingerprint;
        retryDelay = 1500;
        const current = captureSnapshot();
        if (JSON.stringify(current) !== lastSavedSnapshot) {
          pendingSnapshot = current;
          scheduleSave();
        }
      } catch (error) {
        if (disposed) return;
        notifyInvalidCredential(error);
        if (!pendingSnapshot) pendingSnapshot = account;
        scheduleSave(retryDelay);
        retryDelay = Math.min(retryDelay * 2, 15_000);
      } finally {
        saving = false;
      }
    };

    const attachStoreSubscription = () => {
      if (unsubscribe || !initialized) return;
      unsubscribe = useTerminal.subscribe((state) => {
        if (disposed || applyingRemote || !initialized) return;
        const account = selectSharedPaperAccount(state);
        const fingerprint = JSON.stringify(account);
        if (fingerprint === lastSavedSnapshot) {
          pendingSnapshot = null;
          if (saveTimer !== null) window.clearTimeout(saveTimer);
          saveTimer = null;
          return;
        }
        pendingSnapshot = account;
        scheduleSave();
      });
    };

    const initialize = async () => {
      const remote = await syncAccount();
      if (disposed) return;
      if (remote) {
        applyRemote(remote.account, remote.revision);
        attachStoreSubscription();
        return;
      }
      if (source !== "vantex") {
        return;
      }
      const account = captureSnapshot();
      const result = await saveAccount(0, account);
      if (disposed) return;
      if (result.status === "conflict") {
        applyRemote(result.account, result.revision);
        attachStoreSubscription();
        return;
      }
      revision = result.revision;
      lastSavedSnapshot = JSON.stringify(account);
      initialized = true;
      attachStoreSubscription();
      const current = captureSnapshot();
      if (JSON.stringify(current) !== lastSavedSnapshot) {
        pendingSnapshot = current;
        scheduleSave();
      }
    };

    const refresh = async () => {
      if (disposed || polling) return;
      polling = true;
      try {
        if (!initialized) {
          await initialize();
          return;
        }
        if (saving || saveTimer !== null || pendingSnapshot) return;
        const remote = await syncAccount();
        if (disposed) return;
        if (saving || saveTimer !== null || pendingSnapshot) return;
        if (remote && remote.revision > revision) {
          applyRemote(remote.account, remote.revision);
          attachStoreSubscription();
        }
      } catch (error) {
        if (disposed) return;
        notifyInvalidCredential(error);
      } finally {
        polling = false;
      }
    };

    void refresh();
    const pollTimer = window.setInterval(
      () => void refresh(),
      botRunning ? RUNNING_BOT_SYNC_POLL_MS : IDLE_SYNC_POLL_MS,
    );
    return () => {
      disposed = true;
      window.clearInterval(pollTimer);
      if (saveTimer !== null) window.clearTimeout(saveTimer);
      unsubscribe?.();
    };
  }, [botRunning, hydrated, source]);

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
    let streamConnected = false;
    let inFlight = false;
    let retryDelay = 1000;
    let timeout: number | null = null;
    const controller = new AbortController();
    const lastStreamUpdate = new Map<string, number>();
    let connection: HubConnection | null = null;

    const clearFallback = () => {
      if (timeout === null) return;
      window.clearTimeout(timeout);
      timeout = null;
    };

    const scheduleFallback = (delay = retryDelay) => {
      if (disposed || streamConnected || timeout !== null) return;
      timeout = window.setTimeout(() => {
        timeout = null;
        void pollBiquote();
      }, delay);
    };

    const pollBiquote = async () => {
      if (disposed || inFlight || streamConnected) return;
      inFlight = true;
      const requestStartedAt = Date.now();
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
          const quotes: Partial<Record<string, Quote>> = {};
          for (const [symbol, quote] of Object.entries(parsed.quotes)) {
            if ((lastStreamUpdate.get(symbol) ?? 0) < requestStartedAt) {
              quotes[symbol] = quote;
            }
          }
          const unavailable = parsed.unavailable.filter(
            (symbol) => (lastStreamUpdate.get(symbol) ?? 0) < requestStartedAt,
          );
          if (Object.keys(quotes).length > 0) {
            market.applyBiquoteQuotes(quotes, unavailable, parsed.error);
          }
          retryDelay = 1000;
        }
      } catch (error) {
        if (!disposed && !streamConnected) {
          market.reportFeedError(
            error instanceof Error ? error.message : "Unable to read live quotes.",
          );
          retryDelay = Math.min(retryDelay * 2, 10_000);
        }
      } finally {
        inFlight = false;
        scheduleFallback();
      }
    };

    const applyStreamTick = (payload: unknown) => {
      const tick = parseBiquoteStreamTick(payload);
      if (!tick) return;
      lastStreamUpdate.set(tick.symbol, Date.now());
      const unavailable = market.feedStatus.unavailable.filter((symbol) => symbol !== tick.symbol);
      market.applyBiquoteQuotes({ [tick.symbol]: tick.quote }, unavailable);
    };

    const subscribe = async () => {
      if (!connection || disposed) return;
      await connection.invoke(
        "Subscribe",
        SYMBOLS.map(({ id }) => id),
      );
      if (disposed) return;
      streamConnected = true;
      clearFallback();
    };

    const startStream = async () => {
      try {
        const { HubConnectionBuilder, LogLevel } = await import("@microsoft/signalr");
        if (disposed) return;
        const hub = new HubConnectionBuilder()
          .withUrl("https://biquote.io/hubs/tick", { withCredentials: false })
          .withAutomaticReconnect({
            nextRetryDelayInMilliseconds: ({ previousRetryCount }) =>
              Math.min(1000 * 2 ** previousRetryCount, 15_000),
          })
          .configureLogging(LogLevel.Warning)
          .build();
        connection = hub;
        hub.on("ReceiveTick", applyStreamTick);
        hub.onreconnecting((error) => {
          if (disposed) return;
          streamConnected = false;
          market.reportFeedError(
            error
              ? `Biquote stream reconnecting: ${error.message}`
              : "Biquote stream reconnecting.",
          );
          scheduleFallback(0);
        });
        hub.onreconnected(() => {
          void subscribe().catch((error: unknown) => {
            if (disposed) return;
            streamConnected = false;
            market.reportFeedError(
              error instanceof Error ? error.message : "Unable to resubscribe to Biquote.",
            );
            scheduleFallback(0);
          });
        });
        hub.onclose((error) => {
          if (disposed) return;
          streamConnected = false;
          market.reportFeedError(
            error
              ? `Biquote stream disconnected: ${error.message}`
              : "Biquote stream disconnected.",
          );
          scheduleFallback(0);
        });
        await hub.start();
        await subscribe();
      } catch (error) {
        if (disposed) return;
        market.reportFeedError(
          error instanceof Error
            ? `Biquote stream unavailable: ${error.message}`
            : "Biquote stream unavailable.",
        );
        scheduleFallback(0);
      }
    };

    void pollBiquote();
    void startStream();
    return () => {
      disposed = true;
      clearFallback();
      controller.abort();
      connection?.off("ReceiveTick", applyStreamTick);
      if (connection) void connection.stop();
    };
  }, []);

  return null;
}
