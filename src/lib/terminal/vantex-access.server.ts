import { getSql } from "@/lib/db";
import { accessCodeHash, accessCodesMatch } from "./access-code.server";

export async function hasVantexAccess(userId: string): Promise<boolean> {
  const expected = process.env.VANTEX_ACCESS_CODE?.trim();
  if (!expected) return false;

  const sql = await getSql();
  const rows = await sql.query<{ user_id: string }>(
    "select user_id from vantex_access_grants where user_id = $1 and code_hash = $2",
    [userId, accessCodeHash(expected)],
  );
  return rows.length > 0;
}

export async function grantVantexAccess(userId: string, candidate: string): Promise<void> {
  const expected = process.env.VANTEX_ACCESS_CODE?.trim();
  if (!expected) {
    throw new Error("Access-code verification is not configured. Contact support.");
  }
  if (!accessCodesMatch(candidate.trim(), expected)) {
    throw new Error("That access code is not valid. Check it and try again.");
  }

  const sql = await getSql();
  await sql.query(
    `insert into vantex_access_grants (user_id, code_hash)
     values ($1, $2)
     on conflict (user_id) do update
     set code_hash = excluded.code_hash, granted_at = now()`,
    [userId, accessCodeHash(expected)],
  );
}

export async function revokeVantexAccess(userId: string): Promise<void> {
  const sql = await getSql();
  await sql.query("delete from vantex_access_grants where user_id = $1", [userId]);
}

export async function requireVantexAccess(userId: string): Promise<void> {
  if (!(await hasVantexAccess(userId))) {
    throw new Error("A valid VANTEX access code is required.");
  }
}
