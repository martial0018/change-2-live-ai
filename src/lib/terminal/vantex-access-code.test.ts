import assert from "node:assert/strict";
import test from "node:test";
import { accessCodesMatch } from "./access-code.server.ts";

test("access code comparison accepts the exact code", () => {
  assert.equal(accessCodesMatch("Vantex-Access-1", "Vantex-Access-1"), true);
});

test("access code comparison rejects a wrong or empty code", () => {
  assert.equal(accessCodesMatch("Vantex-Access-2", "Vantex-Access-1"), false);
  assert.equal(accessCodesMatch("", "Vantex-Access-1"), false);
});
