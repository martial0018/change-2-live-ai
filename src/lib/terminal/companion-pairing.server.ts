import { createHash, randomBytes } from "node:crypto";
import type { Sql } from "../db";
import {
  INVALID_COMPANION_CODE,
  INVALID_COMPANION_CREDENTIAL,
  type CompanionApp,
} from "./companion-auth.ts";

function digest(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}

export async function createCompanionPairingCode(
  sql: Pick<Sql, "query">,
  userId: string,
): Promise<string> {
  const code = randomBytes(32).toString("base64url");
  await sql.query(
    `insert into shared_companion_pairings (user_id, code_hash, expires_at, redeemed_apps)
     values ($1, $2, now() + interval '10 minutes', '{}')
     on conflict (user_id) do update
     set code_hash = excluded.code_hash,
         expires_at = excluded.expires_at,
         redeemed_apps = '{}',
         created_at = now()`,
    [userId, digest(code)],
  );
  return code;
}

export async function redeemCompanionPairingCode(
  sql: Pick<Sql, "query">,
  code: string,
  app: CompanionApp,
): Promise<string> {
  const credential = randomBytes(32).toString("base64url");
  const rows = await sql.query<{ user_id: string }>(
    `with claimed as (
       update shared_companion_pairings
       set redeemed_apps = array_append(redeemed_apps, $2)
       where code_hash = $1
         and expires_at > now()
         and not ($2 = any(redeemed_apps))
       returning user_id
     )
     insert into shared_companion_tokens (token_hash, user_id, app, expires_at)
     select $3, user_id, $2, now() + interval '365 days'
     from claimed
     returning user_id`,
    [digest(code), app, digest(credential)],
  );
  if (!rows[0]) throw new Error(INVALID_COMPANION_CODE);
  return credential;
}

export async function requireCompanionUserId(
  sql: Pick<Sql, "query">,
  credential: string,
  app: CompanionApp,
): Promise<string> {
  const rows = await sql.query<{ user_id: string }>(
    `select user_id
     from shared_companion_tokens
     where token_hash = $1 and app = $2 and expires_at > now()`,
    [digest(credential), app],
  );
  if (!rows[0]) throw new Error(INVALID_COMPANION_CREDENTIAL);
  return rows[0].user_id;
}

export async function revokeCompanionAccess(
  sql: Pick<Sql, "query">,
  userId: string,
  app: CompanionApp,
): Promise<void> {
  await sql.query(
    `with removed as (
       delete from shared_companion_tokens where user_id = $1 and app = $2
     )
     update shared_companion_pairings
     set redeemed_apps = array_append(redeemed_apps, $2)
     where user_id = $1 and not ($2 = any(redeemed_apps))`,
    [userId, app],
  );
}
