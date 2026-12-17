import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { getLiveQuotesSnapshot } from "./live-quotes.server";
import { normalizeVolume } from "./math";
import {
  parseSharedPaperAccount,
  sharedPaperAccountSchema,
  type SharedPaperAccount,
} from "./shared-account";
import { persistSharedPaperAccount } from "./shared-account.persistence";
import { getSymbol } from "./symbols";
import {
  advanceVantexBotTick,
  startVantexBot,
  stopVantexBot,
  VANTEX_TICK_MS,
} from "./vantex-bot";

type StoredAccountRow = {
  revision: number;
  state: unknown;
};

function parseStoredAccount(value: unknown): SharedPaperAccount {
  return parseSharedPaperAccount(value);
}

async function readStoredAccount(userId: string): Promise<{
  revision: number;
  account: SharedPaperAccount;
} | null> {
  const sql = await getSql();
  const rows = await sql.query<StoredAccountRow>(
    "select revision, state from shared_paper_accounts where user_id = $1",
    [userId],
  );
  const row = rows[0];
  return row ? { revision: row.revision, account: parseStoredAccount(row.state) } : null;
}

async function updateVantexBot(
  userId: string,
  update: (account: SharedPaperAccount) => SharedPaperAccount,
): Promise<{ revision: number; account: SharedPaperAccount }> {
  const sql = await getSql();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const stored = await readStoredAccount(userId);
    if (!stored) {
      throw new Error("The shared paper account is not ready yet. Wait for sync and try again.");
    }
    const account = update(stored.account);
    if (account === stored.account) return stored;
    const saved = await persistSharedPaperAccount(sql, userId, stored.revision, account);
    if (saved) return { revision: saved.revision, account };
  }
  throw new Error("The shared paper account kept changing. Wait for sync and try again.");
}

export const syncSharedPaperAccount = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const stored = await readStoredAccount(context.userId);
    if (
      !stored ||
      !stored.account.vantexBot.running ||
      Date.now() - stored.account.vantexBot.lastTickAt < VANTEX_TICK_MS
    ) {
      return stored;
    }

    const snapshot = await getLiveQuotesSnapshot();
    const nextAccount = advanceVantexBotTick(stored.account, snapshot);
    if (!nextAccount) return stored;

    const sql = await getSql();
    const saved = await persistSharedPaperAccount(
      sql,
      context.userId,
      stored.revision,
      nextAccount,
    );
    if (saved) return { revision: saved.revision, account: nextAccount };

    const latest = await readStoredAccount(context.userId);
    if (!latest) {
      throw new Error("The shared paper account disappeared during a bot tick.");
    }
    return latest;
  });

const startBotInputSchema = z
  .object({
    symbol: z.string().min(1).max(32),
    volume: z.number().finite().min(0.01).max(100),
  })
  .strict();

export const startSharedVantexBot = createServerFn({ method: "POST" })
  .validator((input: unknown) => startBotInputSchema.parse(input))
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    if (!getSymbol(data.symbol)) throw new Error("Choose a supported trading instrument.");
    const volume = normalizeVolume(data.volume);
    if (volume === null) throw new Error("Lot size must be between 0.01 and 100.00.");
    return updateVantexBot(context.userId, (account) =>
      startVantexBot(account, data.symbol, volume),
    );
  });

export const stopSharedVantexBot = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) =>
    updateVantexBot(context.userId, (account) => stopVantexBot(account)),
  );

const saveInputSchema = z
  .object({
    expectedRevision: z.number().int().nonnegative(),
    account: sharedPaperAccountSchema,
  })
  .strict();

export const saveSharedPaperAccount = createServerFn({ method: "POST" })
  .validator((input: unknown) => saveInputSchema.parse(input))
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const saved = await persistSharedPaperAccount(
      sql,
      context.userId,
      data.expectedRevision,
      data.account,
    );
    if (saved) return { status: "saved" as const, revision: saved.revision };

    const current = await sql.query<StoredAccountRow>(
      "select revision, state from shared_paper_accounts where user_id = $1",
      [context.userId],
    );
    const row = current[0];
    if (!row) {
      throw new Error("The shared paper account changed during save; reload and retry.");
    }
    return {
      status: "conflict" as const,
      revision: row.revision,
      account: parseStoredAccount(row.state),
    };
  });
