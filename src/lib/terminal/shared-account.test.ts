import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "../db.ts";
import { cleanLegacyDisplayCopy } from "./display-copy.ts";
import { persistSharedPaperAccount } from "./shared-account.persistence.ts";
import {
  createStoppedVantexBot,
  MAX_PAPER_ACCOUNT_BALANCE,
  parseSharedPaperAccount,
  sharedPaperAccountSchema,
  type SharedPaperAccount,
} from "./shared-account.ts";
import {
  getPaperWithdrawalStatus,
  PAPER_WITHDRAWAL_PROCESSING_MS,
  preparePaperFundsTransaction,
  summarizePaperFundsTransactions,
} from "./paper-funds.ts";

test("cleans legacy labels from account status and activity copy", () => {
  assert.equal(
    cleanLegacyDisplayCopy("Bot stopped. Start it to run live-market paper trades."),
    "Bot stopped. Start it to run live-market trades.",
  );
  assert.equal(
    cleanLegacyDisplayCopy(
      "Paper server connected. Quotes are simulated — this desk is not a live brokerage.",
    ),
    "Trading server connected. Quotes are indicative — this desk is not a live brokerage.",
  );
  assert.equal(
    cleanLegacyDisplayCopy("Bot stopped after reaching the 5-trade limit."),
    "Bot stopped.",
  );
});

const validAccount: SharedPaperAccount = {
  balance: 10_000,
  leverage: 100,
  paperFundsTransactions: [],
  ticketSeq: 100_001,
  positions: [
    {
      ticket: 100_000,
      symbol: "EURUSD",
      side: "buy",
      volume: 0.1,
      openPrice: 1.08,
      sl: null,
      tp: null,
      openTime: 1_700_000_000_000,
      comment: "Vantex",
    },
  ],
  orders: [],
  history: [],
  journal: [],
  alerts: [],
  vantexBot: createStoppedVantexBot(),
};

test("shared account schema accepts a valid paper-trading snapshot", () => {
  assert.deepEqual(sharedPaperAccountSchema.parse(validAccount), validAccount);
});

test("shared account supports leverage up to 1:2000", () => {
  assert.equal(
    sharedPaperAccountSchema.safeParse({ ...validAccount, leverage: 2000 }).success,
    true,
  );
  assert.equal(
    sharedPaperAccountSchema.safeParse({ ...validAccount, leverage: 2001 }).success,
    false,
  );
});

test("legacy shared accounts parse with a stopped Vantex bot", () => {
  const legacyAccount = Object.fromEntries(
    Object.entries(validAccount).filter(([key]) => key !== "vantexBot"),
  );
  assert.deepEqual(parseSharedPaperAccount(legacyAccount).vantexBot, createStoppedVantexBot());
});

test("legacy Vantex bot state migrates its active trade count to a position limit", () => {
  const legacyBot = Object.fromEntries(
    Object.entries(validAccount.vantexBot).filter(
      ([key]) => key !== "positionLimit" && key !== "activePositions",
    ),
  );
  const state = {
    ...legacyBot,
    tradeLimit: 5,
    ticket: 100_000,
    openedAt: 1_700_000_000_000,
    simulation: {
      ticket: 100_000,
      startedAt: 1_700_000_000_000,
      targetPips: 2,
      randomWalk: false,
      currentPips: 0,
    },
  };
  const migrated = parseSharedPaperAccount({ ...validAccount, vantexBot: state });
  assert.equal(migrated.vantexBot.positionLimit, 5);
  assert.deepEqual(migrated.vantexBot.activePositions, [
    {
      ticket: 100_000,
      startedAt: state.simulation.startedAt,
      targetPips: state.simulation.targetPips,
      simulatedMidOffset: null,
    },
  ]);
});

test("legacy quote-based counters reset before simulated results are collected", () => {
  const legacyBot = Object.fromEntries(
    Object.entries(validAccount.vantexBot).filter(([key]) => key !== "outcomeModel"),
  );
  const migrated = parseSharedPaperAccount({
    ...validAccount,
    vantexBot: {
      ...legacyBot,
      outcomeModel: "simulated_75",
      wins: 376,
      losses: 238,
      closes: 614,
      events: [{ time: 1, text: "Old live-quote result" }],
    },
  });
  assert.equal(migrated.vantexBot.outcomeModel, "simulated_90");
  assert.equal(migrated.vantexBot.wins, 0);
  assert.equal(migrated.vantexBot.losses, 0);
  assert.equal(migrated.vantexBot.closes, 0);
  assert.deepEqual(migrated.vantexBot.events, []);
});

test("Vantex migrates previously persisted per-position simulation state", () => {
  const startedAt = 1_700_000_000_000;
  const migrated = parseSharedPaperAccount({
    ...validAccount,
    vantexBot: {
      ...validAccount.vantexBot,
      outcomeModel: "simulated_75",
      activePositions: [
        {
          ticket: 100_000,
          simulation: {
            ticket: 100_000,
            startedAt,
            targetPips: 2,
            randomWalk: false,
            currentPips: 1,
          },
        },
      ],
    },
  });
  assert.deepEqual(migrated.vantexBot.activePositions, [
    { ticket: 100_000, startedAt, targetPips: null, simulatedMidOffset: null },
  ]);
});

test("shared account schema rejects invalid positions and unexpected account fields", () => {
  assert.equal(
    sharedPaperAccountSchema.safeParse({
      ...validAccount,
      positions: [{ ...validAccount.positions[0], volume: -1 }],
    }).success,
    false,
  );
  assert.equal(
    sharedPaperAccountSchema.safeParse({ ...validAccount, userId: "another-user" }).success,
    false,
  );
});

test("paper deposits and withdrawals update the shared balance and ledger", () => {
  const account: SharedPaperAccount = {
    ...validAccount,
    balance: 1_000,
    positions: [],
    paperFundsTransactions: [],
  };

  const deposit = preparePaperFundsTransaction(account, "deposit", 250.5, {}, 100);
  assert.deepEqual(deposit, {
    ok: true,
    balance: 1_250.5,
    transaction: { id: "100-0", createdAt: 100, direction: "deposit", amount: 250.5 },
  });

  const withdrawal = preparePaperFundsTransaction(
    { ...account, paperFundsTransactions: [deposit.transaction] },
    "withdrawal",
    125.25,
    {},
    200,
    "USDT (TRC20)",
  );
  assert.deepEqual(withdrawal, {
    ok: true,
    balance: 874.75,
    transaction: {
      id: "200-1",
      createdAt: 200,
      direction: "withdrawal",
      amount: 125.25,
      detail: "USDT (TRC20)",
    },
  });
  assert.ok(deposit.ok);
  assert.ok(withdrawal.ok);
  assert.equal(
    sharedPaperAccountSchema.safeParse({
      ...account,
      balance: withdrawal.balance,
      paperFundsTransactions: [deposit.transaction, withdrawal.transaction],
    }).success,
    true,
  );
  assert.deepEqual(
    summarizePaperFundsTransactions([deposit.transaction, withdrawal.transaction], 0),
    { deposit: 250.5, withdrawal: 125.25 },
  );
  assert.deepEqual(
    summarizePaperFundsTransactions([deposit.transaction, withdrawal.transaction], 150),
    { deposit: 0, withdrawal: 125.25 },
  );
});

test("paper withdrawals finish processing after ten minutes", () => {
  const createdAt = 1_000;
  assert.equal(getPaperWithdrawalStatus(createdAt, createdAt), "processing");
  assert.equal(
    getPaperWithdrawalStatus(createdAt, createdAt + PAPER_WITHDRAWAL_PROCESSING_MS - 1),
    "processing",
  );
  assert.equal(
    getPaperWithdrawalStatus(createdAt, createdAt + PAPER_WITHDRAWAL_PROCESSING_MS),
    "successful",
  );
});

test("paper funds reject invalid precision, overdraws, and balances beyond the shared limit", () => {
  const account: SharedPaperAccount = {
    ...validAccount,
    balance: 100,
    positions: [],
    paperFundsTransactions: [],
  };

  assert.equal(preparePaperFundsTransaction(account, "deposit", 1.001, {}).ok, false);
  assert.equal(preparePaperFundsTransaction(account, "withdrawal", 100.01, {}).ok, false);
  assert.equal(
    preparePaperFundsTransaction(
      { ...account, balance: MAX_PAPER_ACCOUNT_BALANCE },
      "deposit",
      0.01,
      {},
    ).ok,
    false,
  );
});

test("shared account persistence requires revision zero to create an account", async () => {
  const database = new PGlite();
  try {
    await database.exec(`
      create table shared_paper_accounts (
        user_id text primary key,
        state jsonb not null,
        revision integer not null default 1 check (revision > 0),
        updated_at timestamptz not null default now()
      )
    `);
    const sql: Pick<Sql, "query"> = {
      query: async <T>(text: string, params: unknown[] = []) =>
        (await database.query<T>(text, params)).rows,
    };

    assert.equal(await persistSharedPaperAccount(sql, "user-1", 3, validAccount), null);
    const accounts = await database.query<{ user_id: string }>(
      "select user_id from shared_paper_accounts",
    );
    assert.deepEqual(accounts.rows, []);

    assert.deepEqual(await persistSharedPaperAccount(sql, "user-1", 0, validAccount), {
      revision: 1,
    });
    assert.equal(await persistSharedPaperAccount(sql, "user-1", 2, validAccount), null);
    assert.deepEqual(await persistSharedPaperAccount(sql, "user-1", 1, validAccount), {
      revision: 2,
    });
    const deposit = {
      id: "funds-1",
      createdAt: 1_700_000_000_001,
      direction: "deposit" as const,
      amount: 25,
    };
    const fundedAccount = {
      ...validAccount,
      balance: validAccount.balance + deposit.amount,
      paperFundsTransactions: [deposit],
    };
    assert.deepEqual(await persistSharedPaperAccount(sql, "user-1", 2, fundedAccount), {
      revision: 3,
    });
    const savedState = await sql.query<{ state: unknown }>(
      "select state from shared_paper_accounts where user_id = $1",
      ["user-1"],
    );
    assert.deepEqual(parseSharedPaperAccount(savedState[0]?.state).paperFundsTransactions, [
      deposit,
    ]);

    const competingWrites = await Promise.all([
      persistSharedPaperAccount(sql, "user-1", 3, { ...validAccount, balance: 11_000 }),
      persistSharedPaperAccount(sql, "user-1", 3, { ...validAccount, balance: 12_000 }),
    ]);
    assert.equal(competingWrites.filter(Boolean).length, 1);
    assert.equal(competingWrites.filter((result) => result === null).length, 1);
  } finally {
    await database.close();
  }
});
