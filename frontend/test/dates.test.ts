import test from "node:test";
import assert from "node:assert/strict";
import { from12h, isoToDisplay, parseDate, parseTime, timeToDisplay, to12h } from "../src/lib/dates.ts";

test("date display and parsing", () => {
  assert.equal(isoToDisplay("2027-01-15"), "15-Jan-2027");
  assert.equal(isoToDisplay("nope"), "");
  assert.equal(parseDate("15-Jan-2027"), "2027-01-15");
  assert.equal(parseDate("5 january 2027"), "2027-01-05");
  assert.equal(parseDate("15/01/2027"), "2027-01-15");
  assert.equal(parseDate("15.1.2027"), "2027-01-15");
  assert.equal(parseDate("29-Feb-2028"), "2028-02-29");
  assert.equal(parseDate("29-Feb-2027"), "");
  assert.equal(parseDate("31-Apr-2027"), "");
  assert.equal(parseDate("15-Foo-2027"), "");
  assert.equal(parseDate("15-Jan"), "");
});

test("time display and parsing", () => {
  assert.equal(timeToDisplay("21:30"), "09:30 PM");
  assert.equal(timeToDisplay("00:05"), "12:05 AM");
  assert.equal(timeToDisplay("12:00"), "12:00 PM");
  assert.equal(parseTime("9:30 pm"), "21:30");
  assert.equal(parseTime("09:30PM"), "21:30");
  assert.equal(parseTime("12:00 AM"), "00:00");
  assert.equal(parseTime("12:15 pm"), "12:15");
  assert.equal(parseTime("21:30"), "21:30");
  assert.equal(parseTime("13:00 pm"), "");
  assert.equal(parseTime("25:00"), "");
  assert.equal(parseTime("9"), "");
  assert.equal(parseTime("9 am"), "09:00");
});

test("12-hour helpers round trip", () => {
  for (let h = 0; h < 24; h++) for (const m of [0, 7, 59]) {
    const v = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    const t = to12h(v);
    assert.equal(from12h(t.h, t.m, t.ap), v);
  }
});
