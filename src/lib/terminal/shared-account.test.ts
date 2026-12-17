import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "../db.ts";
import { persistSharedPaperAccount } from "./shared-account.persistence.ts";
import {
  createStoppedVantexBot,
  parseSharedPaperAccount,
  sharedPaperAccountSchema,
  type SharedPaperAccount,
} from "./shared-account.ts";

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

test("legacy shared accounts parse with a stopped Vantex bot", () => {
  const legacyAccount = Object.fromEntries(
    Object.entries(validAccount).filter(([key]) => key !== "vantexBot"),
  );
  assert.deepEqual(parseSharedPaperAccount(legacyAccount).vantexBot, createStoppedVantexBot());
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
    const competingWrites = await Promise.all([
      persistSharedPaperAccount(sql, "user-1", 2, { ...validAccount, balance: 11_000 }),
      persistSharedPaperAccount(sql, "user-1", 2, { ...validAccount, balance: 12_000 }),
    ]);
    assert.equal(competingWrites.filter(Boolean).length, 1);
    assert.equal(competingWrites.filter((result) => result === null).length, 1);
  } finally {
    await database.close();
  }
});
