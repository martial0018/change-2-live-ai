import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  createCompanionPairingCode,
  redeemCompanionPairingCode,
  requireCompanionUserId,
  revokeCompanionAccess,
} from "./companion-pairing.server.ts";
import {
  INVALID_COMPANION_CODE,
  INVALID_COMPANION_CREDENTIAL,
} from "./companion-auth.ts";

test("companion codes are hashed, app-scoped, single-use, expiring, and revocable", async () => {
  const db = new PGlite();
  await db.waitReady;
  await db.exec(`create table "user" (id text primary key);
    insert into "user" (id) values ('owner-1');`);
  const migration = await readFile(
    new URL("../../../migrations/0004_companion_pairing.sql", import.meta.url),
    "utf8",
  );
  await db.exec(migration);
  const sql = {
    query: async <T>(text: string, params: unknown[] = []) =>
      (await db.query<T>(text, params)).rows,
  };

  try {
    const code = await createCompanionPairingCode(sql, "owner-1");
    const storedPairing = await sql.query<{ code_hash: string }>(
      "select code_hash from shared_companion_pairings where user_id = $1",
      ["owner-1"],
    );
    assert.notEqual(storedPairing[0]?.code_hash, code);

    const fbsCredential = await redeemCompanionPairingCode(sql, code, "fbs");
    assert.equal(await requireCompanionUserId(sql, fbsCredential, "fbs"), "owner-1");
    await assert.rejects(
      requireCompanionUserId(sql, fbsCredential, "meridian"),
      new RegExp(INVALID_COMPANION_CREDENTIAL),
    );
    await assert.rejects(
      redeemCompanionPairingCode(sql, code, "fbs"),
      new RegExp(INVALID_COMPANION_CODE),
    );

    const meridianCredential = await redeemCompanionPairingCode(sql, code, "meridian");
    assert.equal(
      await requireCompanionUserId(sql, meridianCredential, "meridian"),
      "owner-1",
    );

    await revokeCompanionAccess(sql, "owner-1", "fbs");
    await assert.rejects(
      requireCompanionUserId(sql, fbsCredential, "fbs"),
      new RegExp(INVALID_COMPANION_CREDENTIAL),
    );
    assert.equal(
      await requireCompanionUserId(sql, meridianCredential, "meridian"),
      "owner-1",
    );

    const expiredCode = await createCompanionPairingCode(sql, "owner-1");
    await sql.query(
      `update shared_companion_pairings set expires_at = now() - interval '1 minute'
       where user_id = $1`,
      ["owner-1"],
    );
    await assert.rejects(
      redeemCompanionPairingCode(sql, expiredCode, "fbs"),
      new RegExp(INVALID_COMPANION_CODE),
    );
  } finally {
    await db.close();
  }
});
