import { describe, it, expect } from "vitest";
import { parseTimestamp, isValidTimezone } from "../src/time";

// DEC-004: every timestamp becomes a UTC instant.
describe("parseTimestamp", () => {
  it("ISO with Z is read as UTC", () => {
    expect(parseTimestamp("2026-11-01T10:00:00Z", "Asia/Kolkata")).toBe(Date.UTC(2026, 10, 1, 10, 0, 0));
  });

  it("ISO without seconds is accepted", () => {
    expect(parseTimestamp("2026-11-01T10:00Z", "UTC")).toBe(Date.UTC(2026, 10, 1, 10, 0, 0));
  });

  it("dd/mm/yyyy is day-first and read in the learner's timezone", () => {
    // 30/11/2026 12:27 IST (UTC+5:30) = 06:57Z. 30 is not a month, so day-first is the only reading.
    expect(parseTimestamp("30/11/2026 12:27", "Asia/Kolkata")).toBe(Date.UTC(2026, 10, 30, 6, 57, 0));
  });

  it("zone-less timestamp is read in the learner's timezone", () => {
    expect(parseTimestamp("2026-11-07 01:57:00", "Asia/Kolkata")).toBe(Date.UTC(2026, 10, 6, 20, 27, 0));
  });

  it("DST is respected: New York in July is UTC-4, in January UTC-5", () => {
    expect(parseTimestamp("2026-07-01 12:00:00", "America/New_York")).toBe(Date.UTC(2026, 6, 1, 16, 0, 0));
    expect(parseTimestamp("2026-01-01 12:00:00", "America/New_York")).toBe(Date.UTC(2026, 0, 1, 17, 0, 0));
  });

  it.each(["", "   ", "not a date", "2026-13-01T10:00:00Z", "31/02/2026 10:00", "2026-11-01 25:00:00", "11/31/2026 10:00"])(
    "returns null for %j",
    (text) => {
      expect(parseTimestamp(text, "Asia/Kolkata")).toBeNull();
    },
  );

  it("returns null for a zone-less timestamp when the timezone is unknown", () => {
    expect(parseTimestamp("2026-11-07 01:57:00", "Mars/Olympus")).toBeNull();
  });

  it("an unknown timezone does not matter for a Z timestamp", () => {
    expect(parseTimestamp("2026-11-01T10:00:00Z", "Mars/Olympus")).toBe(Date.UTC(2026, 10, 1, 10, 0, 0));
  });

  it("isValidTimezone", () => {
    expect(isValidTimezone("Asia/Kolkata")).toBe(true);
    expect(isValidTimezone("Mars/Olympus")).toBe(false);
  });
});
