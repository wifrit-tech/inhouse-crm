import assert from "node:assert/strict";
import test from "node:test";
import { feeProgress } from "@crm/shared/fee-progress";

// The web app has no test setup, so the calculation of its fee cards is tested here.
test("more paid than the total: the bar stops at 100 and the excess is its own badge", () => {
  assert.deepEqual(feeProgress({ total: 5_000, paid: 20_000, remaining: 0, excess: 15_000 }), { percent: 100, pendingPercent: 0, badges: ["PAID", "EXCESS"] });
});

test("a total of 0 gives an empty bar and is never fully paid", () => {
  assert.deepEqual(feeProgress({ total: 0, paid: 0, remaining: 0, excess: 0 }), { percent: 0, pendingPercent: 0, badges: [] });
  assert.deepEqual(feeProgress({ total: 0, paid: 500, pending: 100, remaining: 0, excess: 500 }), { percent: 0, pendingPercent: 0, badges: ["CHECKING", "EXCESS"] });
});

test("a cheque that is not cleared keeps the fee from being fully paid", () => {
  assert.deepEqual(feeProgress({ total: 50_000, paid: 50_000, chequesPending: 10_000, remaining: 0, excess: 0 }), { percent: 100, pendingPercent: 0, badges: ["CHEQUE_PENDING"] });
});

test("an unpaid fee with a cheque shows both what remains and the cheque", () => {
  assert.deepEqual(feeProgress({ total: 100_000, paid: 15_000, chequesPending: 20_000, remaining: 85_000, excess: 0 }), { percent: 15, pendingPercent: 20, badges: ["REMAINING", "CHEQUE_PENDING"] });
  // The cheque covers the whole rest, but the rest is still due until the cheque is cleared.
  assert.deepEqual(feeProgress({ total: 100_000, paid: 80_000, chequesPending: 20_000, remaining: 20_000, excess: 0 }).badges, ["REMAINING", "CHEQUE_PENDING"]);
});

test("receipts that are being checked are not paid, also when nothing else remains", () => {
  assert.deepEqual(feeProgress({ total: 20_000, paid: 10_000, pending: 10_000, remaining: 0, excess: 0 }), { percent: 50, pendingPercent: 50, badges: ["CHECKING"] });
  assert.deepEqual(feeProgress({ total: 20_000, paid: 10_000, pending: 6_000, remaining: 4_000, excess: 0 }).badges, ["REMAINING", "CHECKING"]);
});

test("a concession counts, and the bar is not full one rupee before the end", () => {
  assert.deepEqual(feeProgress({ total: 30_000, paid: 25_000, concession: 5_000, remaining: 0, excess: 0 }), { percent: 100, pendingPercent: 0, badges: ["PAID"] });
  assert.deepEqual(feeProgress({ total: 20_000, paid: 19_999, remaining: 1, excess: 0 }), { percent: 99, pendingPercent: 0, badges: ["REMAINING"] });
  // 0.1 + 0.2 is not exactly 0.3 in floating point.
  assert.deepEqual(feeProgress({ total: 0.3, paid: 0.1, concession: 0.2, remaining: 0, excess: 0 }).badges, ["PAID"]);
});
