import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addDays, daysBetween, isDate, isTimeZone, localDate, offsetAt, startOfDay, toIso } from "../src/dates.ts";

const SYDNEY = "Australia/Sydney";
const at = (iso: string) => Date.parse(iso);

describe("time zones", () => {
  it("knows real zones and refuses others", () => {
    for (const zone of [SYDNEY, "UTC", "America/New_York", "Asia/Kolkata", "Asia/Kathmandu"]) assert.equal(isTimeZone(zone), true, zone);
    for (const zone of ["", "Mars/Olympus", "Australia/Sydney; DROP TABLE"]) assert.equal(isTimeZone(zone), false, zone);
  });

  it("gives the offset, summer and winter", () => {
    assert.equal(offsetAt(SYDNEY, at("2026-12-30T00:00:00Z")), 11 * 3600_000);
    assert.equal(offsetAt(SYDNEY, at("2026-07-01T00:00:00Z")), 10 * 3600_000);
    assert.equal(offsetAt("Asia/Kathmandu", at("2026-12-30T00:00:00Z")), (5 * 60 + 45) * 60_000);
    assert.equal(offsetAt("UTC", at("2026-12-30T12:34:56.789Z")), 0);
  });

  it("tells the local date of a moment", () => {
    assert.equal(localDate(SYDNEY, at("2026-12-29T12:59:59Z")), "2026-12-29");
    assert.equal(localDate(SYDNEY, at("2026-12-29T13:00:00Z")), "2026-12-30");
    assert.equal(localDate("America/New_York", at("2026-12-30T03:00:00Z")), "2026-12-29");
  });

  it("finds when a local day starts, across the clock changes", () => {
    assert.equal(toIso(startOfDay(SYDNEY, "2026-12-30")), "2026-12-29T13:00:00Z");
    assert.equal(toIso(startOfDay(SYDNEY, "2026-07-01")), "2026-06-30T14:00:00Z");
    // Sydney's clocks go back on 5 April 2026 and forward on 4 October 2026, at 2 or 3 am.
    assert.equal(toIso(startOfDay(SYDNEY, "2026-04-05")), "2026-04-04T13:00:00Z");
    assert.equal(toIso(startOfDay(SYDNEY, "2026-04-06")), "2026-04-05T14:00:00Z");
    assert.equal(toIso(startOfDay(SYDNEY, "2026-10-04")), "2026-10-03T14:00:00Z");
    assert.equal(toIso(startOfDay(SYDNEY, "2026-10-05")), "2026-10-04T13:00:00Z");
    assert.equal(toIso(startOfDay("UTC", "2026-12-30")), "2026-12-30T00:00:00Z");
  });
});

describe("dates", () => {
  it("knows a real date", () => {
    assert.equal(isDate("2026-12-30"), true);
    assert.equal(isDate("2028-02-29"), true);
    for (const value of ["2026-02-30", "2026-13-01", "26-12-30", "2026-12-30T00:00", ""]) assert.equal(isDate(value), false, value);
  });
  it("counts and steps days", () => {
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(addDays("2026-03-01", -1), "2026-02-28");
    assert.equal(daysBetween("2026-12-01", "2027-01-01"), 31);
  });
});
