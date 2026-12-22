import assert from "node:assert/strict";
import test from "node:test";
import { createCoalescedNotifier } from "./coalesced-notifier.ts";

test("coalesces rapid revisions and notifies with the latest value", async () => {
  let revision = 0;
  const notifiedRevisions: number[] = [];
  const notify = createCoalescedNotifier(
    () => notifiedRevisions.push(revision),
    100,
  );

  for (let index = 0; index < 20; index += 1) {
    revision += 1;
    notify();
  }
  await new Promise((resolve) => setTimeout(resolve, 150));

  assert.ok(notifiedRevisions.length < 20);
  assert.equal(notifiedRevisions.at(-1), revision);
});
