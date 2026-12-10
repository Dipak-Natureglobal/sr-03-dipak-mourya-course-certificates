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

  it("pct_complete above 100 does NOT reject the row: the field is ignored (Q9), so a warning only", () => {
    const result = validateRow(PM101, row({ pct_complete: "175" }));
    expect(result.status).toBe("ok");
    expect(result.warnings).toContain("percentage ignored: out of range");
  });

  it("pct_complete below 0 or not a number is also ignored with a warning", () => {
    expect(validateRow(PM101, row({ pct_complete: "-5" })).status).toBe("ok");
    const r = validateRow(PM101, row({ pct_complete: "12.5" }));
    expect(r.status).toBe("ok");
    expect(r.warnings).toContain("percentage ignored: invalid");
  });

  it("a valid percentage gives no warning", () => {
    expect(validateRow(PM101, row({ pct_complete: "100" })).warnings).toEqual([]);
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
  it("module membership is checked against the RESOLVED version, not the row's stamp (Q2)", () => {
    // M3 exists only in version 1. The row is stamped 3 by the export error; the learner enrolled on 1.
    const stamped = row({ module_id: "M3", enrolled_version: "3" });
    expect(validateRow(PM101, stamped).status).toBe("excluded");
    expect(validateRow(PM101, stamped, "1").status).toBe("ok");
  });

  it("M9 stays excluded whichever version is resolved", () => {
    expect(validateRow(PM101, row({ module_id: "M9", enrolled_version: "3" }), "1").status).toBe("excluded");
  });

  it("a row for a module not in the course version is excluded, not rejected", () => {
    const result = validateRow(PM101, row({ module_id: "M9", enrolled_version: "1" }));
    expect(result.status).toBe("excluded");
    expect(result.reasons).toContain("module M9 is not in course version 1");
  });
});
