import { describe, it, expect } from "vitest";
import { evaluateEligibility } from "../src/eligibility";
import { computeProgress } from "../src/progress";
import { earliestEnrolledVersion } from "../src/enrollment";
import { validateRow } from "../src/validation";
import type { CourseDefinition } from "../src/types";
import { PM101, row } from "./fixtures";

describe("edge cases: eligibility", () => {
  it("version unresolved (tied earliest rows) holds the learner: no certificate", () => {
    const rows = [
      row({ enrolled_version: "1", completed_at: "2026-11-01T10:00:00Z" }),
      row({ enrolled_version: "2", module_id: "M2", completed_at: "2026-11-01T10:00:00Z" }),
    ];
    const r = evaluateEligibility(PM101, rows);
    expect(r.eligible).toBe(false);
    expect(r.reason).toBe("version unresolved");
  });

  it("unknown enrolled version is held, not crashed", () => {
    const r = evaluateEligibility(PM101, [row({ enrolled_version: "9" })]);
    expect(r.eligible).toBe(false);
    expect(r.reason).toBe("version unresolved");
  });

  it("a course version with no assessment flag cannot issue a certificate", () => {
    const noFlag: CourseDefinition = {
      ...PM101,
      versions: { "1": { modules: [{ id: "M1", mandatory: true }] } },
    };
    const r = evaluateEligibility(noFlag, [row({ module_id: "M1" })]);
    expect(r.eligible).toBe(false);
    expect(r.reason).toBe("score missing");
  });

  it("no rows at all is not eligible and does not throw", () => {
    expect(evaluateEligibility(PM101, []).eligible).toBe(false);
  });

  it("D5: the latest assessment row that has a score wins", () => {
    const rows = [
      row({ module_id: "M1" }),
      row({ module_id: "M2" }),
      row({ module_id: "M3", assessment_score: "0.40", completed_at: "2026-11-05T10:00:00Z" }),
      row({ module_id: "M3", assessment_score: "0.85", completed_at: "2026-11-09T10:00:00Z" }),
      row({ module_id: "M3", assessment_score: "", completed_at: "2026-11-12T10:00:00Z" }),
    ];
    const r = evaluateEligibility(PM101, rows);
    expect(r.eligible).toBe(true);
    expect(r.scoreHundredths).toBe(85);
  });

  it("D5: a later lower score replaces an earlier pass (latest wins, not best)", () => {
    const rows = [
      row({ module_id: "M1" }),
      row({ module_id: "M2" }),
      row({ module_id: "M3", assessment_score: "0.90", completed_at: "2026-11-05T10:00:00Z" }),
      row({ module_id: "M3", assessment_score: "0.50", completed_at: "2026-11-09T10:00:00Z" }),
    ];
    expect(evaluateEligibility(PM101, rows).reason).toBe("below pass mark");
  });

  it("a withdrawn row blocks even when other rows are active (withdrawal is permanent)", () => {
    const rows = [
      row({ module_id: "M1" }),
      row({ module_id: "M2", enrollment_status: "withdrawn" }),
    ];
    expect(evaluateEligibility(PM101, rows).reason).toBe("withdrawn");
  });
});

describe("edge cases: progress and enrollment", () => {
  it("unknown version gives 0 of 0 and 0%, no crash", () => {
    expect(computeProgress(PM101, "9", [row()])).toEqual({ percent: 0, completedMandatory: 0, totalMandatory: 0 });
  });

  it("a row with a blank completed_at is not a completion", () => {
    expect(computeProgress(PM101, "1", [row({ module_id: "M1", completed_at: "" })]).completedMandatory).toBe(0);
  });

  it("an undatable row is skipped; if none can be dated the version is null", () => {
    expect(earliestEnrolledVersion([row({ completed_at: "garbage" })])).toBeNull();
    expect(earliestEnrolledVersion([])).toBeNull();
  });
});

describe("edge cases: row validation", () => {
  it.each([
    [{ learner_name: "  " }, "learner name missing"],
    [{ timezone: "Mars/Olympus" }, "timezone invalid"],
    [{ enrollment_status: "paused" }, "status invalid"],
    [{ completed_at: "yesterday" }, "completed_at invalid"],
  ])("rejects %j with reason %j", (override, reason) => {
    const r = validateRow(PM101, row(override));
    expect(r.status).toBe("rejected");
    expect(r.reasons).toContain(reason);
  });

  it("a blank percentage is allowed (it is ignored anyway)", () => {
    expect(validateRow(PM101, row({ pct_complete: "" })).status).toBe("ok");
  });

  it("several problems are all reported, not just the first", () => {
    const r = validateRow(PM101, row({ learner_id: "bad", assessment_score: "9", pct_complete: "300" }));
    expect(r.reasons).toEqual(expect.arrayContaining(["learner id invalid", "score invalid"]));
    expect(r.reasons).not.toContain("percentage out of range");
  });

  it("a rejected row is not also reported as excluded (rejection wins)", () => {
    expect(validateRow(PM101, row({ module_id: "M9", learner_id: "bad" })).status).toBe("rejected");
  });
});
