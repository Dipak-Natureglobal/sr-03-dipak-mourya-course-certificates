import { describe, it, expect } from "vitest";
import { validateRow, parseScore } from "../src/validation";
import { PM101, row } from "./fixtures";

describe("T-11 invalid values are rejected", () => {
  it.each([
    ["1.01", "score invalid"],
    ["-1", "score invalid"],
    ["abc", "score invalid"],
    ["70", "score invalid"],
    ["0.701", "score invalid"],
  ])("score %j is rejected", (score, reason) => {
    const result = validateRow(PM101, row({ module_id: "M3", enrolled_version: "1", assessment_score: score }));
    expect(result.status).toBe("rejected");
    expect(result.reasons).toContain(reason);
  });

  it("pct_complete above 100 is rejected", () => {
    const result = validateRow(PM101, row({ pct_complete: "175" }));
    expect(result.status).toBe("rejected");
    expect(result.reasons).toContain("percentage out of range");
  });

  it("pct_complete below 0 is rejected", () => {
    expect(validateRow(PM101, row({ pct_complete: "-5" })).status).toBe("rejected");
  });

  it("a blank score is valid on a non-assessment module", () => {
    expect(validateRow(PM101, row({ module_id: "M1", assessment_score: "" })).status).toBe("ok");
  });

  it("a malformed learner ID is rejected", () => {
    expect(validateRow(PM101, row({ learner_id: "X-1" })).status).toBe("rejected");
  });

  it("an unknown enrolled version is rejected", () => {
    expect(validateRow(PM101, row({ enrolled_version: "9" })).status).toBe("rejected");
  });

  it("parseScore accepts exactly 0 to 1 with at most two decimals, as whole hundredths", () => {
    expect(parseScore("0.70")).toEqual({ ok: true, hundredths: 70 });
    expect(parseScore("0.69")).toEqual({ ok: true, hundredths: 69 });
    expect(parseScore("1")).toEqual({ ok: true, hundredths: 100 });
    expect(parseScore("1.01")).toEqual({ ok: false, reason: "score invalid" });
  });
});

describe("T-12 module M9 is excluded and reported", () => {
  it("a row for a module not in the course version is excluded, not rejected", () => {
    const result = validateRow(PM101, row({ module_id: "M9", enrolled_version: "1" }));
    expect(result.status).toBe("excluded");
    expect(result.reasons).toContain("module M9 is not in course version 1");
  });
});
