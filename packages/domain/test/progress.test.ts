import { describe, it, expect } from "vitest";
import { computeProgress } from "../src/progress";
import { PM101, row } from "./fixtures";

// Version 1 mandatory modules: M1, M2, M3. Optional: M4.
describe("T-01 progress = completed mandatory / total mandatory", () => {
  it("0 of 3 mandatory completed gives 0%", () => {
    const p = computeProgress(PM101, "1", []);
    expect(p.percent).toBe(0);
    expect(p.completedMandatory).toBe(0);
    expect(p.totalMandatory).toBe(3);
  });

  it("3 of 3 mandatory completed gives 100%", () => {
    const rows = ["M1", "M2", "M3"].map((m) => row({ module_id: m }));
    expect(computeProgress(PM101, "1", rows).percent).toBe(100);
  });

  it("2 of 3 mandatory completed gives 66% (floored, never rounded up)", () => {
    const rows = ["M1", "M2"].map((m) => row({ module_id: m }));
    expect(computeProgress(PM101, "1", rows).percent).toBe(66);
  });

  it("optional module completion does not change the percentage", () => {
    const rows = [row({ module_id: "M1" }), row({ module_id: "M4" })];
    const p = computeProgress(PM101, "1", rows);
    expect(p.completedMandatory).toBe(1);
    expect(p.percent).toBe(33);
  });
});

describe("T-02 progress never above 100 and ignores export pct_complete", () => {
  it("export pct_complete of 175 is ignored; result is computed from modules", () => {
    const rows = ["M1", "M2", "M3"].map((m) => row({ module_id: m, pct_complete: "175" }));
    expect(computeProgress(PM101, "1", rows).percent).toBe(100);
  });

  it("duplicate rows for the same module count once", () => {
    const rows = [
      row({ module_id: "M1", pct_complete: "20" }),
      row({ module_id: "M1", pct_complete: "40", completed_at: "2026-11-01T10:05:00Z" }),
    ];
    expect(computeProgress(PM101, "1", rows).completedMandatory).toBe(1);
  });

  it("result is always between 0 and 100 inclusive", () => {
    const rows = ["M1", "M2", "M3", "M1", "M2", "M3", "M4"].map((m) => row({ module_id: m }));
    const { percent } = computeProgress(PM101, "1", rows);
    expect(percent).toBeGreaterThanOrEqual(0);
    expect(percent).toBeLessThanOrEqual(100);
  });
});
