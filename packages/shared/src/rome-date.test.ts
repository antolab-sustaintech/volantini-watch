import { describe, expect, it } from "vitest";
import { romeCalendarDate } from "./rome-date.js";

describe("romeCalendarDate", () => {
  it.each([
    ["winter before UTC midnight", "2026-01-15T23:30:00.000Z", "2026-01-16"],
    ["winter after UTC midnight", "2026-01-16T00:30:00.000Z", "2026-01-16"],
    ["summer before UTC midnight", "2026-07-15T23:30:00.000Z", "2026-07-16"],
    ["summer after UTC midnight", "2026-07-16T00:30:00.000Z", "2026-07-16"],
    ["Rome New Year before UTC midnight", "2026-12-31T23:30:00.000Z", "2027-01-01"],
  ])("uses the Europe/Rome date for %s", (_label, instant, expected) => {
    expect(romeCalendarDate(new Date(instant))).toBe(expected);
  });

  it.each([
    ["just before spring forward", "2026-03-29T00:59:59.999Z", "2026-03-29"],
    ["at spring forward", "2026-03-29T01:00:00.000Z", "2026-03-29"],
    ["before Rome midnight after spring forward", "2026-03-29T21:59:59.999Z", "2026-03-29"],
    ["at Rome midnight after spring forward", "2026-03-29T22:00:00.000Z", "2026-03-30"],
  ])("handles the calendar date %s", (_label, instant, expected) => {
    expect(romeCalendarDate(new Date(instant))).toBe(expected);
  });

  it.each([
    ["just before fall back", "2026-10-25T00:59:59.999Z", "2026-10-25"],
    ["at fall back", "2026-10-25T01:00:00.000Z", "2026-10-25"],
    ["before Rome midnight after fall back", "2026-10-25T22:59:59.999Z", "2026-10-25"],
    ["at Rome midnight after fall back", "2026-10-25T23:00:00.000Z", "2026-10-26"],
  ])("handles the calendar date %s", (_label, instant, expected) => {
    expect(romeCalendarDate(new Date(instant))).toBe(expected);
  });
});
