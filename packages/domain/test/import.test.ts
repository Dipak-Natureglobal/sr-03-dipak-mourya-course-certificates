import { describe, it, expect } from "vitest";
import { planImport, type ExistingState } from "../src/import";
import { PM101, row } from "./fixtures";

const EMPTY: ExistingState = { learners: [], records: [] };
const T = (iso: string) => Date.parse(iso);

const existing = (over: Partial<ExistingState> = {}): ExistingState => ({
  learners: [{ learner_id: "L-001", name: "Test Learner", timezone: "Asia/Kolkata", enrolled_version: "1", status: "active" }],
  records: [{ learner_id: "L-001", module_id: "M1", completed_at_ms: T("2026-11-01T10:00:00Z"), score_hundredths: null }],
  ...over,
});

describe("T-17 planImport: add, update, unchanged", () => {
  it("a new learner and module is added; the learner takes the earliest row's version", () => {
    const rows = [
      row({ enrolled_version: "2", module_id: "M1", completed_at: "2026-11-01T10:00:00Z" }),
      row({ enrolled_version: "3", module_id: "M2", completed_at: "2026-12-01T10:00:00Z" }),
    ];
    const plan = planImport(PM101, EMPTY, rows);
    expect(plan.summary).toMatchObject({ added: 2, updated: 0, unchanged: 0, failed: 0, held: 0 });
    expect(plan.learners).toEqual([
      { learner_id: "L-001", name: "Test Learner", timezone: "Asia/Kolkata", enrolled_version: "2", status: "active" },
    ]);
  });

  it("re-importing the same data changes nothing", () => {
    const plan = planImport(PM101, existing(), [row({ module_id: "M1" })]);
    expect(plan.summary).toMatchObject({ added: 0, updated: 0, unchanged: 1 });
    expect(plan.changes).toEqual([]);
    expect(plan.learners).toEqual([]);
  });

  it("a later completed_at updates the record and the audit holds old and new", () => {
    const plan = planImport(PM101, existing(), [row({ module_id: "M1", completed_at: "2026-11-03T10:00:00Z" })]);
    expect(plan.summary.updated).toBe(1);
    expect(plan.changes).toEqual([
      { type: "update", learner_id: "L-001", module_id: "M1", completed_at_ms: T("2026-11-03T10:00:00Z"), score_hundredths: null },
    ]);
    const a = plan.audit.find((e) => e.type === "update")!;
    expect(a.old).toMatchObject({ completed_at_ms: T("2026-11-01T10:00:00Z") });
    expect(a.new).toMatchObject({ completed_at_ms: T("2026-11-03T10:00:00Z") });
  });

  it("an older completed_at than the stored one is skipped; the stored record stays", () => {
    const plan = planImport(PM101, existing(), [row({ module_id: "M1", completed_at: "2026-10-01T10:00:00Z" })]);
    expect(plan.summary.skipped).toBe(1);
    expect(plan.changes).toEqual([]);
    expect(plan.outcomes[0].reasons).toContain("older than stored record");
  });

  it("a blank score never overwrites a stored score", () => {
    const state = existing({
      records: [{ learner_id: "L-001", module_id: "M3", completed_at_ms: T("2026-11-01T10:00:00Z"), score_hundredths: 85 }],
    });
    const plan = planImport(PM101, state, [row({ module_id: "M3", assessment_score: "", completed_at: "2026-11-05T10:00:00Z" })]);
    expect(plan.changes[0]).toMatchObject({ type: "update", score_hundredths: 85 });
  });

  it("a new valid score replaces the stored score", () => {
    const state = existing({
      records: [{ learner_id: "L-001", module_id: "M3", completed_at_ms: T("2026-11-01T10:00:00Z"), score_hundredths: 55 }],
    });
    const plan = planImport(PM101, state, [row({ module_id: "M3", assessment_score: "0.80", completed_at: "2026-11-05T10:00:00Z" })]);
    expect(plan.changes[0]).toMatchObject({ score_hundredths: 80 });
  });
});

describe("T-17 planImport: duplicates in one file (DEC-005)", () => {
  it("latest completed_at wins; the earlier row is skipped as superseded", () => {
    const rows = [
      row({ module_id: "M1", completed_at: "2026-11-01T10:05:00Z", pct_complete: "40" }),
      row({ module_id: "M1", completed_at: "2026-11-01T10:00:00Z", pct_complete: "20" }),
    ];
    const plan = planImport(PM101, EMPTY, rows);
    expect(plan.summary).toMatchObject({ added: 1, skipped: 1 });
    expect(plan.changes[0]).toMatchObject({ completed_at_ms: T("2026-11-01T10:05:00Z") });
    expect(plan.outcomes[1].reasons).toContain("superseded by a later row in the file");
  });

  it("row order in the file does not change the result", () => {
    const a = row({ module_id: "M1", completed_at: "2026-11-01T10:05:00Z" });
    const b = row({ module_id: "M1", completed_at: "2026-11-01T10:00:00Z" });
    expect(planImport(PM101, EMPTY, [a, b]).changes).toEqual(planImport(PM101, EMPTY, [b, a]).changes);
  });
});

describe("T-11 planImport: invalid rows keep the previous valid record", () => {
  it("an invalid score fails the row, the stored record is untouched, and the audit says why", () => {
    const state = existing({
      records: [{ learner_id: "L-001", module_id: "M3", completed_at_ms: T("2026-11-01T10:00:00Z"), score_hundredths: 75 }],
    });
    const plan = planImport(PM101, state, [row({ module_id: "M3", assessment_score: "1.5", completed_at: "2026-11-09T10:00:00Z" })]);
    expect(plan.summary.failed).toBe(1);
    expect(plan.changes).toEqual([]);
    const a = plan.audit.find((e) => e.type === "reject")!;
    expect(a.reason).toContain("score invalid");
  });

  it("a bad pct_complete does not fail the row (Q9); it is added with a warning", () => {
    const plan = planImport(PM101, EMPTY, [row({ module_id: "M1", pct_complete: "175" })]);
    expect(plan.summary).toMatchObject({ added: 1, failed: 0 });
    expect(plan.outcomes[0].warnings).toContain("percentage ignored: out of range");
    expect(plan.audit.some((e) => e.type === "warning")).toBe(true);
  });

  it("one bad row does not block the learner's other valid rows", () => {
    const rows = [row({ module_id: "M1" }), row({ module_id: "M2", assessment_score: "x" }), row({ module_id: "M2", assessment_score: "", completed_at: "2026-11-02T10:00:00Z" })];
    const plan = planImport(PM101, EMPTY, rows);
    expect(plan.summary.failed).toBe(1);
    expect(plan.summary.added).toBe(2);
  });
});

describe("T-12 planImport: excluded modules", () => {
  it("M9 is skipped and reported, not failed, and does not create a record", () => {
    const plan = planImport(PM101, EMPTY, [row({ module_id: "M9" })]);
    expect(plan.summary).toMatchObject({ skipped: 1, failed: 0, added: 0 });
    expect(plan.changes).toEqual([]);
    expect(plan.outcomes[0].reasons[0]).toContain("M9");
  });

  it("a module not in the stamped version is checked against the learner's real version (Q2)", () => {
    // Learner is enrolled on v1 (stored). The row is stamped 3, but M3 is a version 1 module.
    const plan = planImport(PM101, existing(), [row({ module_id: "M3", enrolled_version: "3", assessment_score: "0.80", completed_at: "2026-11-05T10:00:00Z" })]);
    expect(plan.summary.added).toBe(1);
  });
});

describe("T-18 planImport: withdrawn learners are never reactivated (D11)", () => {
  const withdrawn = existing({
    learners: [{ learner_id: "L-001", name: "Test Learner", timezone: "Asia/Kolkata", enrolled_version: "1", status: "withdrawn" }],
  });

  it("an active row for a withdrawn learner fails and the learner stays withdrawn", () => {
    const plan = planImport(PM101, withdrawn, [row({ module_id: "M2", enrollment_status: "active" })]);
    expect(plan.summary.failed).toBe(1);
    expect(plan.outcomes[0].reasons).toContain("cannot reactivate a withdrawn learner");
    expect(plan.learners).toEqual([]);
    expect(plan.changes).toEqual([]);
  });

  it("a withdrawn row for a withdrawn learner is fine", () => {
    const plan = planImport(PM101, withdrawn, [row({ module_id: "M2", enrollment_status: "withdrawn" })]);
    expect(plan.summary.failed).toBe(0);
    expect(plan.summary.added).toBe(1);
  });

  it("a withdrawn row for an active learner sets the learner to withdrawn, audited", () => {
    const plan = planImport(PM101, existing(), [row({ module_id: "M2", enrollment_status: "withdrawn" })]);
    expect(plan.learners).toEqual([{ learner_id: "L-001", name: "Test Learner", timezone: "Asia/Kolkata", enrolled_version: "1", status: "withdrawn" }]);
    expect(plan.audit.some((e) => e.type === "learner" && e.reason === "status changed to withdrawn")).toBe(true);
  });

  it("a new learner arriving as withdrawn is created withdrawn", () => {
    const plan = planImport(PM101, EMPTY, [row({ enrollment_status: "withdrawn" })]);
    expect(plan.learners[0].status).toBe("withdrawn");
  });
});

describe("T-03 / D16 planImport: version resolution and holds", () => {
  it("tied earliest rows with different versions hold the learner: nothing is written", () => {
    const rows = [
      row({ enrolled_version: "1", module_id: "M1", completed_at: "2026-11-01T10:00:00Z" }),
      row({ enrolled_version: "2", module_id: "M2", completed_at: "2026-11-01T10:00:00Z" }),
    ];
    const plan = planImport(PM101, EMPTY, rows);
    expect(plan.summary).toMatchObject({ held: 2, added: 0 });
    expect(plan.changes).toEqual([]);
    expect(plan.learners).toEqual([]);
    expect(plan.outcomes[0].reasons).toContain("version unresolved");
  });
});

describe("T-17 planImport: bookkeeping and safety", () => {
  it("every input row has exactly one outcome and the summary adds up", () => {
    const rows = [
      row({ module_id: "M1" }),
      row({ module_id: "M9" }),
      row({ module_id: "M2", assessment_score: "bad" }),
      row({ module_id: "M1", completed_at: "2026-10-01T10:00:00Z" }),
    ];
    const plan = planImport(PM101, EMPTY, rows);
    const s = plan.summary;
    expect(plan.outcomes).toHaveLength(rows.length);
    expect(s.added + s.updated + s.unchanged + s.skipped + s.failed + s.held).toBe(rows.length);
  });

  it("an existing learner's different name is kept and noted in the audit (previous valid value kept)", () => {
    const plan = planImport(PM101, existing(), [row({ learner_name: "Someone Else", module_id: "M1" })]);
    expect(plan.learners).toEqual([]);
    expect(plan.audit.some((e) => e.type === "learner" && e.reason === "name differs, kept existing")).toBe(true);
  });

  it("does not modify its inputs", () => {
    const state = existing();
    const before = JSON.stringify(state);
    const rows = [row({ module_id: "M1", completed_at: "2026-11-09T10:00:00Z" })];
    const rowsBefore = JSON.stringify(rows);
    planImport(PM101, state, rows);
    expect(JSON.stringify(state)).toBe(before);
    expect(JSON.stringify(rows)).toBe(rowsBefore);
  });

  it("an empty row list is a valid empty plan", () => {
    const plan = planImport(PM101, EMPTY, []);
    expect(plan.summary).toEqual({ added: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0, held: 0 });
  });

  it("applying the plan then importing the same file again changes nothing (idempotent)", () => {
    const rows = [row({ module_id: "M1" }), row({ module_id: "M2", completed_at: "2026-11-02T10:00:00Z" })];
    const first = planImport(PM101, EMPTY, rows);
    const state: ExistingState = {
      learners: first.learners,
      records: first.changes.map((c) => ({ learner_id: c.learner_id, module_id: c.module_id, completed_at_ms: c.completed_at_ms, score_hundredths: c.score_hundredths })),
    };
    const second = planImport(PM101, state, rows);
    expect(second.summary).toMatchObject({ added: 0, updated: 0, unchanged: 2 });
    expect(second.changes).toEqual([]);
  });
});
