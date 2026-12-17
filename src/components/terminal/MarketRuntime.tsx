import { useEffect, useRef, useState } from "react";
import { authEnabled } from "@/lib/auth/client";
import { market } from "@/lib/terminal/engine";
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
const RUNNING_BOT_SYNC_POLL_MS = 500;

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
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const syncNoticeRef = useRef<string | null>(null);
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
    let noticeTimer: number | null = null;
    let unsubscribe: (() => void) | null = null;
    let pendingSnapshot: SharedPaperAccount | null = null;
    let lastSavedSnapshot = "";

    const showNotice = (message: string | null, dismissAfter?: number) => {
      if (noticeTimer !== null) window.clearTimeout(noticeTimer);
      noticeTimer = null;
      syncNoticeRef.current = message;
      setSyncNotice(message);
      if (message && dismissAfter !== undefined) {
        noticeTimer = window.setTimeout(() => {
          syncNoticeRef.current = null;
          setSyncNotice(null);
        }, dismissAfter);
      }
    };

    if (botRunning && syncNoticeRef.current?.toLowerCase().includes("updated")) {
      showNotice(null);
    }

    const captureSnapshot = () => selectSharedPaperAccount(useTerminal.getState());
    const syncAccount = () =>
      source === "vantex"
        ? syncSharedPaperAccount()
        : syncCompanionPaperAccount({
            data: { app: source, credential },
          });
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
          const shouldNotify =
            JSON.stringify(result.account) !== fingerprint &&
            !useTerminal.getState().vantexBot.running &&
            !result.account.vantexBot.running;
          applyRemote(result.account, result.revision);
          if (shouldNotify) {
            showNotice("Another app updated the paper account. Its latest state was loaded.", 5000);
          }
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
        const message =
          error instanceof Error ? error.message : "Unable to save the shared account.";
        showNotice(`Account sync failed: ${message}`);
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
        showNotice("Shared paper account connected.", 2500);
        return;
      }
      if (source !== "vantex") {
        showNotice("No shared paper account is ready yet. Open Vantex once to initialize it.");
        return;
      }
      const account = captureSnapshot();
      const result = await saveAccount(0, account);
      if (disposed) return;
      if (result.status === "conflict") {
        applyRemote(result.account, result.revision);
        showNotice("Shared paper account connected.", 2500);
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
      showNotice("Vantex paper account is now shared across the apps.", 4500);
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
          const shouldNotify =
            !useTerminal.getState().vantexBot.running && !remote.account.vantexBot.running;
          applyRemote(remote.account, remote.revision);
          attachStoreSubscription();
          if (shouldNotify) showNotice("Paper account updated from another app.", 2500);
        } else if (syncNoticeRef.current?.startsWith("Account sync failed:")) {
          showNotice(null);
        }
      } catch (error) {
        if (disposed) return;
        notifyInvalidCredential(error);
        const message =
          error instanceof Error ? error.message : "Unable to load the shared account.";
        showNotice(`Account sync failed: ${message}`);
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
      if (noticeTimer !== null) window.clearTimeout(noticeTimer);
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

  return syncNotice ? (
    <div
      role="status"
      className="fixed bottom-4 right-4 z-50 max-w-sm rounded-md border border-line bg-panel px-3 py-2 text-data text-ink shadow-lg"
    >
      {syncNotice}
    </div>
  ) : null;
}
