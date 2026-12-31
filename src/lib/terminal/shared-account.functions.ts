import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { LIVE_QUOTE_MAX_AGE_MS } from "./live-execution";
import { normalizeVolume } from "./math";
import {
  MAX_VANTEX_POSITION_LIMIT,
  parseSharedPaperAccount,
  sharedPaperAccountSchema,
  type SharedPaperAccount,
} from "./shared-account";
import { persistSharedPaperAccount } from "./shared-account.persistence";
import { getSymbol, SYMBOLS } from "./symbols";
import type { Quote } from "./types";
import { advanceVantexBotTick, startVantexBot, stopVantexBot, VANTEX_TICK_MS } from "./vantex-bot";

type StoredAccountRow = {
  revision: number;
  state: unknown;
};

const botQuotesInputSchema = z.record(
  z.string().refine((symbol) => getSymbol(symbol) !== undefined),
  z
    .object({
      bid: z.number().finite().positive(),
      ask: z.number().finite().positive(),
      time: z.number().finite().positive(),
      dayChangePercent: z.number().finite().optional(),
      high: z.number().finite().optional(),
      low: z.number().finite().optional(),
    })
    .strict()
    .refine((quote) => quote.ask >= quote.bid),
);
type BotQuotesInput = z.infer<typeof botQuotesInputSchema>;

function parseStoredAccount(value: unknown): SharedPaperAccount {
  return parseSharedPaperAccount(value);
}

async function readStoredAccount(userId: string): Promise<{
  revision: number;
  account: SharedPaperAccount;
} | null> {
  const sql = await getSql();
  await ensureSharedAccountUser(sql, userId);
  const rows = await sql.query<StoredAccountRow>(
    "select revision, state from shared_paper_accounts where user_id = $1",
    [userId],
  );
  const row = rows[0];
  return row ? { revision: row.revision, account: parseStoredAccount(row.state) } : null;
}

async function ensureSharedAccountUser(sql: Awaited<ReturnType<typeof getSql>>, userId: string) {
  if (userId !== "dev-user") return;
  await sql.query(
    `insert into "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt")
     values ($1, 'Shared Account', $2, true, now(), now())
     on conflict ("id") do nothing`,
    [userId, `${userId}@local.invalid`],
  );
}

async function updateVantexBot(
  userId: string,
  update: (account: SharedPaperAccount) => SharedPaperAccount,
): Promise<{ revision: number; account: SharedPaperAccount }> {
  const sql = await getSql();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const stored = await readStoredAccount(userId);
    if (!stored) {
      throw new Error("The shared account is not ready yet. Wait for sync and try again.");
    }
    const account = update(stored.account);
    if (account === stored.account) return stored;
    const saved = await persistSharedPaperAccount(sql, userId, stored.revision, account);
    if (saved) return { revision: saved.revision, account };
  }
  throw new Error("The shared account kept changing. Wait for sync and try again.");
}

export const syncSharedPaperAccount = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ quotes: botQuotesInputSchema.nullable() }).strict().parse(input),
  )
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => syncAccountForUser(context.userId, data.quotes));

const startBotInputSchema = z
  .object({
    symbol: z.string().min(1).max(32),
    volume: z.number().finite().min(0.01).max(100),
    positionLimit: z.number().int().min(1).max(MAX_VANTEX_POSITION_LIMIT),
  })
  .strict();

const companionAppSchema = z.enum(["fbs", "meridian"]);
const companionCredentialSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const pairingCodeSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

const companionInputSchema = z
  .object({
    app: companionAppSchema,
    credential: companionCredentialSchema,
    quotes: botQuotesInputSchema.nullable().optional(),
  })
  .strict();

export const createCompanionPairingCode = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const { createCompanionPairingCode: createCode } = await import("./companion-pairing.server");
    return createCode(sql, context.userId);
  });

const redeemPairingInputSchema = z
  .object({
    app: companionAppSchema,
    code: pairingCodeSchema,
  })
  .strict();

export const redeemCompanionPairingCode = createServerFn({ method: "POST" })
  .validator((input: unknown) => redeemPairingInputSchema.parse(input))
  .handler(async ({ data }) => {
    const { assertSameSiteRequest } = await import("../auth/isolation.server");
    assertSameSiteRequest();
    const sql = await getSql();
    const { redeemCompanionPairingCode: redeemCode } = await import("./companion-pairing.server");
    return redeemCode(sql, data.code, data.app);
  });

export const revokeCompanionAppAccess = createServerFn({ method: "POST" })
  .validator((input: unknown) => companionAppSchema.parse(input))
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { revokeCompanionAccess } = await import("./companion-pairing.server");
    await revokeCompanionAccess(sql, context.userId, data);
  });

export const syncCompanionPaperAccount = createServerFn({ method: "POST" })
  .validator((input: unknown) => companionInputSchema.parse(input))
  .handler(async ({ data }) => {
    const { assertSameSiteRequest } = await import("../auth/isolation.server");
    assertSameSiteRequest();
    const sql = await getSql();
    const { requireCompanionUserId } = await import("./companion-pairing.server");
    const userId = await requireCompanionUserId(sql, data.credential, data.app);
    return syncAccountForUser(userId, data.quotes ?? null);
  });

export const startSharedVantexBot = createServerFn({ method: "POST" })
  .validator((input: unknown) => startBotInputSchema.parse(input))
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const { requireVantexAccess } = await import("./vantex-access.server");
    await requireVantexAccess(context.userId);
    if (!getSymbol(data.symbol)) throw new Error("Choose a supported trading instrument.");
    const volume = normalizeVolume(data.volume);
    if (volume === null) throw new Error("Lot size must be between 0.01 and 100.00.");
    return updateVantexBot(context.userId, (account) =>
      startVantexBot(account, data.symbol, volume, data.positionLimit),
    );
  });

export const stopSharedVantexBot = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { requireVantexAccess } = await import("./vantex-access.server");
    await requireVantexAccess(context.userId);
    return updateVantexBot(context.userId, (account) => stopVantexBot(account));
  });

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
    return saveAccountForUser(context.userId, data.expectedRevision, data.account);
  });

export const saveCompanionPaperAccount = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        ...saveInputSchema.shape,
        ...companionInputSchema.shape,
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { assertSameSiteRequest } = await import("../auth/isolation.server");
    assertSameSiteRequest();
    const sql = await getSql();
    const { requireCompanionUserId } = await import("./companion-pairing.server");
    const userId = await requireCompanionUserId(sql, data.credential, data.app);
    return saveAccountForUser(userId, data.expectedRevision, data.account);
  });

async function saveAccountForUser(
  userId: string,
  expectedRevision: number,
  account: SharedPaperAccount,
) {
  const sql = await getSql();
  await ensureSharedAccountUser(sql, userId);
  const saved = await persistSharedPaperAccount(sql, userId, expectedRevision, account);
  if (saved) return { status: "saved" as const, revision: saved.revision };

  const current = await sql.query<StoredAccountRow>(
    "select revision, state from shared_paper_accounts where user_id = $1",
    [userId],
  );
  const row = current[0];
  if (!row) {
    throw new Error("The shared account changed during save; reload and retry.");
  }
  return {
    status: "conflict" as const,
    revision: row.revision,
    account: parseStoredAccount(row.state),
  };
}

async function syncAccountForUser(userId: string, clientQuotes: BotQuotesInput | null) {
  const stored = await readStoredAccount(userId);
  if (
    !stored ||
    !stored.account.vantexBot.running ||
    Date.now() - stored.account.vantexBot.lastTickAt < VANTEX_TICK_MS
  ) {
    return stored;
  }

  const botSymbol = stored.account.vantexBot.symbol;
  const quotes: Partial<Record<string, Quote>> = {};
  const now = Date.now();
  for (const [symbol, quote] of Object.entries(clientQuotes ?? {})) {
    if (Math.abs(now - quote.time) <= LIVE_QUOTE_MAX_AGE_MS) {
      quotes[symbol] = quote;
    }
  }

  if (!quotes[botSymbol]) return stored;

  const snapshot = {
    source: "Biquote" as const,
    connected: true,
    quotes,
    unavailable: SYMBOLS.filter(({ id }) => !quotes[id]).map(({ id }) => id),
    error: null,
  };
  const nextAccount = advanceVantexBotTick(stored.account, snapshot);
  if (!nextAccount) return stored;

  const sql = await getSql();
  const saved = await persistSharedPaperAccount(sql, userId, stored.revision, nextAccount);
  if (saved) return { revision: saved.revision, account: nextAccount };

  const latest = await readStoredAccount(userId);
  if (!latest) {
    throw new Error("The shared account disappeared during a bot tick.");
  }
  return latest;
}
