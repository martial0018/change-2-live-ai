import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { sharedPaperAccountSchema, type SharedPaperAccount } from "./shared-account";
import { persistSharedPaperAccount } from "./shared-account.persistence";

type StoredAccountRow = {
  revision: number;
  state: unknown;
};

function parseStoredAccount(value: unknown): SharedPaperAccount {
  return sharedPaperAccountSchema.parse(
    typeof value === "string" ? JSON.parse(value) : value,
  );
}

export const loadSharedPaperAccount = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const rows = await sql.query<StoredAccountRow>(
      "select revision, state from shared_paper_accounts where user_id = $1",
      [context.userId],
    );
    const row = rows[0];
    return row
      ? { revision: row.revision, account: parseStoredAccount(row.state) }
      : null;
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
