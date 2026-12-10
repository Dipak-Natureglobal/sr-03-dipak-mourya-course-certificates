import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { parseCsv, planImport, type ImportPlan, type RawRow } from "@sr03/domain";
import { applyImport } from "../src/db/importRepo";
import { loadCourse } from "../src/db/course";
import { loadExistingState } from "../src/db/state";
import { PM101, failure, freshDb } from "./helpers";

let pool: pg.Pool;
beforeEach(async () => {
  await pool?.end();
  pool = await freshDb();
});
afterAll(async () => pool?.end());

const row = (o: Partial<RawRow> = {}): RawRow => ({
  learner_id: "L-001",
  learner_name: "Test Learner",
  timezone: "Asia/Kolkata",
  enrolled_version: "1",
  module_id: "M1",
  completed_at: "2026-11-01T10:00:00Z",
  assessment_score: "",
  pct_complete: "100",
  enrollment_status: "active",
  ...o,
});
const count = async (table: string) => (await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n as number;
const plan = async (rows: RawRow[]) => planImport(PM101, await loadExistingState(pool, "PM-101"), rows);
const apply = async (p: ImportPlan, extra: Record<string, unknown> = {}) =>
  applyImport(pool, { courseId: "PM-101", actor: "admin@example.test", filename: "t.csv", plan: p, malformed: [], ...extra });

describe("course as data", () => {
  it("the seeded course loads back exactly as it was defined, including the assessment flags and module order", async () => {
    expect(await loadCourse(pool, "PM-101")).toEqual(PM101);
  });

  it("an unknown course is null", async () => {
    expect(await loadCourse(pool, "NOPE-1")).toBeNull();
  });
});

describe("loadExistingState", () => {
  it("an empty database gives an empty state", async () => {
    expect(await loadExistingState(pool, "PM-101")).toEqual({ learners: [], records: [] });
  });
});

describe("T-17 applyImport: one plan, one transaction", () => {
  it("stores learners, enrollments, progress, audit and the run summary", async () => {
    const p = await plan([row({ module_id: "M1" }), row({ module_id: "M3", assessment_score: "0.80", completed_at: "2026-11-05T10:00:00Z" }), row({ module_id: "M9" })]);
    const { runId } = await apply(p);

    expect(await count("learners")).toBe(1);
    expect(await count("enrollments")).toBe(1);
    expect(await count("module_progress")).toBe(2);
    expect(await count("audit_log")).toBe(p.audit.length);

    const run = (await pool.query("SELECT actor, filename, summary FROM import_runs WHERE id = $1", [runId])).rows[0];
    expect(run.actor).toBe("admin@example.test");
    expect(run.filename).toBe("t.csv");
    expect(run.summary).toMatchObject({ added: 2, skipped: 1, failed: 0 });
    const linked = (await pool.query("SELECT count(*)::int AS n FROM audit_log WHERE import_run_id = $1", [runId])).rows[0].n;
    expect(linked).toBe(p.audit.length);
  });

  it("what is stored loads back as the same existing state", async () => {
    await apply(await plan([row({ module_id: "M3", assessment_score: "0.70", completed_at: "2026-11-05T10:00:00Z" })]));
    const s = await loadExistingState(pool, "PM-101");
    expect(s.learners).toEqual([{ learner_id: "L-001", name: "Test Learner", timezone: "Asia/Kolkata", enrolled_version: "1", status: "active" }]);
    expect(s.records).toEqual([{ learner_id: "L-001", module_id: "M3", completed_at_ms: Date.parse("2026-11-05T10:00:00Z"), score_hundredths: 70 }]);
  });

  it("importing the same file again changes no progress and plans no add or update (idempotent)", async () => {
    const rows = [row({ module_id: "M1" }), row({ module_id: "M2", completed_at: "2026-11-02T10:00:00Z" })];
    await apply(await plan(rows));
    const before = (await pool.query("SELECT * FROM module_progress ORDER BY module_id")).rows;
    const second = await plan(rows);
    expect(second.changes).toEqual([]);
    await apply(second);
    expect((await pool.query("SELECT * FROM module_progress ORDER BY module_id")).rows).toEqual(before);
    expect((await pool.query("SELECT count(*)::int AS n FROM audit_log WHERE action IN ('add','update')")).rows[0].n).toBe(2);
  });

  it("an update keeps old and new values in the audit log (T-21)", async () => {
    await apply(await plan([row({ module_id: "M1", completed_at: "2026-11-01T10:00:00Z" })]));
    await apply(await plan([row({ module_id: "M1", completed_at: "2026-11-03T10:00:00Z" })]));
    const a = (await pool.query("SELECT old, new FROM audit_log WHERE action='update'")).rows[0];
    expect(a.old.completed_at_ms).toBe(Date.parse("2026-11-01T10:00:00Z"));
    expect(a.new.completed_at_ms).toBe(Date.parse("2026-11-03T10:00:00Z"));
  });

  it("malformed CSV lines are stored with the run so the admin summary can show them", async () => {
    const { runId } = await apply(await plan([row()]), { malformed: [{ line: 7, reason: "wrong field count" }] });
    const run = (await pool.query("SELECT malformed FROM import_runs WHERE id=$1", [runId])).rows[0];
    expect(run.malformed).toEqual([{ line: 7, reason: "wrong field count" }]);
  });
});

describe("atomicity: all or nothing", () => {
  it("a plan that breaks a database rule half-way leaves nothing behind", async () => {
    const good = await plan([row({ module_id: "M1" }), row({ module_id: "M2", completed_at: "2026-11-02T10:00:00Z" })]);
    // Corrupt the LAST change so the earlier writes have already happened inside the transaction.
    good.changes[good.changes.length - 1] = { ...good.changes[good.changes.length - 1], score_hundredths: 150 };
    const msg = await failure(apply(good));
    expect(msg).toMatch(/score|check/i);
    for (const t of ["learners", "enrollments", "module_progress", "audit_log", "import_runs"]) expect(await count(t)).toBe(0);
  });

  it("an empty actor is refused before anything is written", async () => {
    const msg = await failure(apply(await plan([row()]), { actor: "  " }));
    expect(msg).toMatch(/actor/i);
    expect(await count("learners")).toBe(0);
  });
});

describe("consistency: the database is the last line of defence", () => {
  it("a stale plan cannot overwrite a newer stored record (latest completed_at wins, DEC-005)", async () => {
    await apply(await plan([row({ module_id: "M1", completed_at: "2026-11-09T10:00:00Z" })]));
    const stale = planImport(PM101, { learners: [], records: [] }, [row({ module_id: "M1", completed_at: "2026-11-01T10:00:00Z" })]);
    await apply(stale);
    const s = await loadExistingState(pool, "PM-101");
    expect(s.records[0].completed_at_ms).toBe(Date.parse("2026-11-09T10:00:00Z"));
  });

  it("two imports applied at the same time both succeed and the later completion wins", async () => {
    const a = planImport(PM101, { learners: [], records: [] }, [row({ module_id: "M1", completed_at: "2026-11-01T10:00:00Z" })]);
    const b = planImport(PM101, { learners: [], records: [] }, [row({ module_id: "M1", completed_at: "2026-11-07T10:00:00Z" })]);
    await Promise.all([apply(a), apply(b)]);
    expect(await count("module_progress")).toBe(1);
    expect((await loadExistingState(pool, "PM-101")).records[0].completed_at_ms).toBe(Date.parse("2026-11-07T10:00:00Z"));
    expect(await count("import_runs")).toBe(2);
  });

  it("an import cannot reactivate a withdrawn learner even if the plan says active (D11)", async () => {
    await apply(await plan([row({ enrollment_status: "withdrawn" })]));
    const forged: ImportPlan = planImport(PM101, { learners: [], records: [] }, [row({ module_id: "M2", enrollment_status: "active", completed_at: "2026-11-02T10:00:00Z" })]);
    await apply(forged);
    expect((await pool.query("SELECT status FROM learners")).rows[0].status).toBe("withdrawn");
  });

  it("a stale plan with a blank score cannot erase a stored score (database-level guard)", async () => {
    await apply(await plan([row({ module_id: "M3", assessment_score: "0.85", completed_at: "2026-11-05T10:00:00Z" })]));
    // planned against an EMPTY state, so the plan itself carries score null for a later completion
    const stale = planImport(PM101, { learners: [], records: [] }, [row({ module_id: "M3", assessment_score: "", completed_at: "2026-11-08T10:00:00Z" })]);
    expect(stale.changes[0].score_hundredths).toBeNull();
    await apply(stale);
    const rec = (await loadExistingState(pool, "PM-101")).records[0];
    expect(rec.score_hundredths).toBe(85);
    expect(rec.completed_at_ms).toBe(Date.parse("2026-11-08T10:00:00Z"));
  });

  it("an import never changes a stored learner's name or timezone", async () => {
    await apply(await plan([row()]));
    const other = planImport(PM101, { learners: [], records: [] }, [row({ learner_name: "Someone Else", timezone: "Asia/Tokyo", module_id: "M2", completed_at: "2026-11-02T10:00:00Z" })]);
    await apply(other);
    const l = (await pool.query("SELECT name, timezone FROM learners")).rows[0];
    expect(l).toEqual({ name: "Test Learner", timezone: "Asia/Kolkata" });
  });

  it("a blank score in a later import keeps the stored score", async () => {
    await apply(await plan([row({ module_id: "M3", assessment_score: "0.85", completed_at: "2026-11-05T10:00:00Z" })]));
    await apply(await plan([row({ module_id: "M3", assessment_score: "", completed_at: "2026-11-08T10:00:00Z" })]));
    expect((await loadExistingState(pool, "PM-101")).records[0].score_hundredths).toBe(85);
  });
});

describe("a CSV text goes all the way through", () => {
  it("parse, plan, apply, then the same text again changes nothing", async () => {
    const text = [
      "learner_id,learner_name,timezone,enrolled_version,module_id,completed_at,assessment_score,pct_complete,enrollment_status",
      "L-001,Ana Rao,Asia/Kolkata,1,M1,2026-11-01T10:00:00Z,,100,active",
      "L-001,Ana Rao,Asia/Kolkata,3,M2,30/11/2026 12:27,,100,active",
      "L-002,Raj Das,Asia/Dubai,2,M5,2026-11-07 01:57:00,0.9,175,withdrawn",
    ].join("\n");
    const parsed = parseCsv(text);
    if (!parsed.ok) throw new Error(parsed.error);
    await apply(await plan(parsed.rows), { malformed: parsed.malformed });
    expect(await count("learners")).toBe(2);
    expect((await pool.query("SELECT status FROM learners WHERE learner_id='L-002'")).rows[0].status).toBe("withdrawn");
    const again = await plan(parsed.rows);
    expect(again.changes).toEqual([]);
    expect(again.learners).toEqual([]);
  });
});
