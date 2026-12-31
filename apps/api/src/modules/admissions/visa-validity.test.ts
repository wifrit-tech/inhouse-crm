import assert from "node:assert/strict";
import test from "node:test";
import { addDays, batchBlockReason, dueVisaAlert, visaAlertMessage, visaCountdown, type VisaFacts } from "./visa-validity.js";

const ENTRY = "2026-12-31";
const facts: VisaFacts = { visaReceived: true, visaReceivedOn: new Date(ENTRY), ticketBooked: false, departureAt: null, batchFlew: false, batchDate: null };
/** Noon in India, so many days after the entry date. */
const onDay = (days: number) => new Date(`${addDays(ENTRY, days)}T12:00:00+05:30`);

test("the countdown on days 0, 30, 40, 44, 45 and 90", () => {
  for (const [day, daysLeft, canFly, alert, text] of [
    [0, 90, true, null, "Entry: 31-12-2026 · 90 days left"],
    [29, 61, true, null, "Entry: 31-12-2026 · 61 days left"],
    [30, 60, true, 30, "Entry: 31-12-2026 · 60 days left"],
    [40, 50, true, 40, "Entry: 31-12-2026 · 50 days left"],
    [44, 46, true, 40, "Entry: 31-12-2026 · 46 days left"],
    [45, 45, false, 45, "Entry: 31-12-2026 · 45 days left"],
    [89, 1, false, 45, "Entry: 31-12-2026 · 1 day left"],
    [90, 0, false, 45, "Entry: 31-12-2026 · Expired"],
    [200, 0, false, 45, "Entry: 31-12-2026 · Expired"],
  ] as const) {
    const visa = visaCountdown(facts, onDay(day))!;
    assert.deepEqual([visa.daysPassed, visa.daysLeft, visa.canFly, visa.text], [day, daysLeft, canFly, text], `day ${day}`);
    assert.equal(visa.flyBy, "2027-02-13");
    assert.equal(dueVisaAlert(visa.daysPassed), alert, `alert on day ${day}`);
  }
});

test("a day starts at midnight in India", () => {
  assert.equal(visaCountdown(facts, new Date("2026-12-31T18:29:59Z"))!.daysLeft, 90);
  assert.equal(visaCountdown(facts, new Date("2026-12-31T18:30:00Z"))!.daysLeft, 89);
  // The last minute of day 44 and the first of day 45.
  assert.equal(visaCountdown(facts, new Date("2027-02-13T23:59:59+05:30"))!.canFly, true);
  assert.equal(visaCountdown(facts, new Date("2027-02-14T00:00:00+05:30"))!.canFly, false);
});

test("there is no countdown before the visa is received with an entry date", () => {
  assert.equal(visaCountdown({ ...facts, visaReceived: false }), null);
  assert.equal(visaCountdown({ ...facts, visaReceivedOn: null }), null);
});

test("the countdown stops on the day of the flight", () => {
  const departureAt = new Date("2027-01-10T20:00:00Z");
  const booked = { ...facts, ticketBooked: true, departureAt };
  assert.equal(visaCountdown(booked, onDay(5))!.flownOn, null, "a booked ticket is not a flight yet");
  for (const day of [20, 60, 120]) {
    const visa = visaCountdown(booked, onDay(day))!;
    // 20:00 in UTC is already the next day in India.
    assert.deepEqual([visa.flownOn, visa.daysLeft, visa.canFly], ["2027-01-11", 79, false]);
    assert.equal(visa.text, "Entry: 31-12-2026 · 79 days left · Flown: 11-01-2027");
  }
  assert.equal(visaCountdown({ ...booked, ticketBooked: false }, onDay(20))!.flownOn, null, "a cancelled ticket is not a flight");

  const batch = { ...facts, batchFlew: true, batchDate: new Date("2027-01-05") };
  assert.deepEqual([visaCountdown(batch, onDay(60))!.flownOn, visaCountdown(batch, onDay(60))!.daysLeft], ["2027-01-05", 85]);
  assert.equal(visaCountdown(batch, onDay(2))!.daysLeft, 88, "a batch marked Fly early still counts down to its date");
  assert.equal(visaCountdown({ ...batch, batchDate: new Date("2026-12-01") }, onDay(3))!.flownOn, null, "that flight was on an earlier visa");
});

test("a batch must depart before day 45 of the visa", () => {
  const visa = visaCountdown(facts, onDay(10));
  assert.equal(batchBlockReason(visa, new Date(addDays(ENTRY, 44))), null);
  assert.equal(batchBlockReason(visa, new Date(addDays(ENTRY, 45))), "The batch departs on 14-02-2027, but the last day to fly on this visa is 13-02-2027. Choose an earlier batch.");
  assert.equal(batchBlockReason(visaCountdown(facts, onDay(44)), new Date(addDays(ENTRY, 44))), null);
  assert.match(batchBlockReason(visaCountdown(facts, onDay(45)), new Date(addDays(ENTRY, 44)))!, /^45 days have passed since the visa entry date \(31-12-2026\)/);
  assert.equal(batchBlockReason(null, new Date("2030-01-01")), null, "a visa still to come blocks nothing");
});

test("alerts name the student and use the agreed words", () => {
  const text = (day: 30 | 40 | 45, passed: number, reader: "student" | "staff") => visaAlertMessage(day, passed, "Asha", reader);
  for (const reader of ["student", "staff"] as const) {
    assert.equal(text(30, 30, reader), "Asha: 30 days of your visa have passed. 15 days are left to fly.");
    assert.equal(text(45, 45, reader), "Asha: You cannot fly on this visa now. Please reapply for the visa.");
  }
  assert.equal(text(40, 40, "student"), "Asha: Only 5 days are left to fly. Contact your counsellor.");
  assert.equal(text(40, 40, "staff"), "Asha: Only 5 days are left to fly. Contact the student and add them to a batch before the deadline.");
  // Sent late, after the server was off.
  assert.equal(text(30, 32, "staff"), "Asha: 32 days of your visa have passed. 13 days are left to fly.");
  assert.match(text(40, 44, "staff"), /^Asha: Only 1 day is left to fly\./);
});
