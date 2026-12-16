import type { Sql } from "../db";
import type { SharedPaperAccount } from "./shared-account";

type SavedRevision = { revision: number };

export async function persistSharedPaperAccount(
  sql: Pick<Sql, "query">,
  userId: string,
  expectedRevision: number,
  account: SharedPaperAccount,
): Promise<SavedRevision | null> {
  const serializedAccount = JSON.stringify(account);
  const rows =
    expectedRevision === 0
      ? await sql.query<SavedRevision>(
          `insert into shared_paper_accounts (user_id, state, revision)
           values ($1, $2::jsonb, 1)
           on conflict (user_id) do nothing
           returning revision`,
          [userId, serializedAccount],
        )
      : await sql.query<SavedRevision>(
          `update shared_paper_accounts
           set state = $2::jsonb,
               revision = revision + 1,
               updated_at = now()
           where user_id = $1 and revision = $3
           returning revision`,
          [userId, serializedAccount, expectedRevision],
        );
  return rows[0] ?? null;
}
