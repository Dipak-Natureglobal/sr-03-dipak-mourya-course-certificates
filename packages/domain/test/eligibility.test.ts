import { describe, it, expect } from "vitest";
import { evaluateEligibility } from "../src/eligibility";
import { PM101, row } from "./fixtures";

// Version 1: M1, M2, M3 mandatory; M3 is the assessment.
const completeV1 = (score: string) => [
  row({ module_id: "M1" }),
  row({ module_id: "M2" }),
  row({ module_id: "M3", assessment_score: score, completed_at: "2026-11-10T10:00:00Z" }),
];

describe("T-04 completion with score 0.70 is eligible", () => {
  it("score 0.70 passes and is eligible", () => {
    expect(evaluateEligibility(PM101, completeV1("0.70")).eligible).toBe(true);
  });

  it("a repeated evaluation gives the same result (pure function)", () => {
    const rows = completeV1("0.80");
    expect(evaluateEligibility(PM101, rows)).toEqual(evaluateEligibility(PM101, rows));
  });
});

describe("T-05 withdrawn learner is not eligible", () => {
  it("complete and passing, but withdrawn: not eligible, reason says withdrawn", () => {
    const rows = completeV1("0.90").map((r) => ({ ...r, enrollment_status: "withdrawn" }));
    const result = evaluateEligibility(PM101, rows);
    expect(result.eligible).toBe(false);
    expect(result.reason).toBe("withdrawn");
  });
});

describe("T-06 score below 0.70 or missing is not eligible", () => {
  it.each([
    ["0.69", "below pass mark"],
    ["0.00", "below pass mark"],
    ["", "score missing"],
    ["abc", "score invalid"],
    ["-0.1", "score invalid"],
    ["1.01", "score invalid"],
  ])("assessment score %j gives not eligible (%s)", (score, reason) => {
    const result = evaluateEligibility(PM101, completeV1(score));
    expect(result.eligible).toBe(false);
    expect(result.reason).toBe(reason);
  });

  it("an incomplete mandatory module makes the learner not eligible", () => {
    const rows = completeV1("0.95").filter((r) => r.module_id !== "M2");
    const result = evaluateEligibility(PM101, rows);
    expect(result.eligible).toBe(false);
    expect(result.reason).toBe("mandatory module incomplete");
  });

  it("an optional module alone does not make the learner eligible", () => {
    const rows = [row({ module_id: "M4" })];
    expect(evaluateEligibility(PM101, rows).eligible).toBe(false);
  });

  it("score 0.7 (one decimal) is the same pass as 0.70", () => {
    expect(evaluateEligibility(PM101, completeV1("0.7")).eligible).toBe(true);
  });
});
