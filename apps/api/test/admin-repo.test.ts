import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { planAdminEdit, type Actor, type RawRow } from "@sr03/domain";
import { applyImport } from "../src/db/importRepo";
import { applyAdminEdit, loadEditTarget, revokeCertificateAdmin } from "../src/db/adminRepo";
import { loadExistingState } from "../src/db/state";
import { planImport } from "@sr03/domain";
import { PM101, failure, freshDb } from "./helpers";

const ADMIN: Actor = { id: "admin@example.test", role: "admin" };
let pool: pg.Pool;
let n = 0;
const newId = () => `CERT-${String(++n).padStart(4, "0")}-ABCD-0000-0000`;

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
const PASSING = (score = "0.80") => [
  row({ module_id: "M1" }),
  row({ module_id: "M2", completed_at: "2026-11-03T10:00:00Z" }),
  row({ module_id: "M3", assessment_score: score, completed_at: "2026-11-05T10:00:00Z" }),
];
async function seed(rows: RawRow[]) {
  const plan = planImport(PM101, await loadExistingState(pool, "PM-101"), rows);
  await applyImport(pool, { courseId: "PM-101", actor: "seed", plan, malformed: [] });
}
async function issueFor(learner = "L-001") {
  const t = await loadEditTarget(pool, PM101, learner);
  if (!t) throw new Error("no target");
  await pool.query(
    `INSERT INTO certificates(certificate_id, learner_id, course_id, version, learner_name, timezone, issued_at, score_hundredths, status)
     VALUES ('CERT-AAAA-AAAA-AAAA-AAAA', $1, 'PM-101', 1, $2, $3, '2026-11-05T10:00:00Z', 80, 'active')`,
    [learner, t.learner.name, t.learner.timezone],
  );
}
const edit = async (e: Parameters<typeof planAdminEdit>[2], actor: Actor = ADMIN, reason = "fix", learner = "L-001") => {
  const t = (await loadEditTarget(pool, PM101, learner))!;
  const plan = planAdminEdit(PM101, t, e, actor, reason, newId);
  if (!plan.ok) throw new Error("plan failed: " + plan.errors.join(","));
  return applyAdminEdit(pool, { courseId: "PM-101", learnerId: learner, actor, plan });
};
const certs = async () => (await pool.query("SELECT certificate_id, version, status, learner_name, score_hundredths, revoked_reason FROM certificates ORDER BY certificate_id")).rows;
const learner = async () => (await pool.query("SELECT name, status FROM learners WHERE learner_id='L-001'")).rows[0];
const auditActions = async () => (await pool.query("SELECT action FROM audit_log WHERE action NOT IN ('add','learner') ORDER BY id")).rows.map((r) => r.action);

describe("loadEditTarget", () => {
  it("returns null for an unknown learner", async () => {
    expect(await loadEditTarget(pool, PM101, "L-999")).toBeNull();
  });

  it("returns the learner, the stored rows in export form and the learner's certificates", async () => {
    await seed(PASSING());
    await issueFor();
    const t = (await loadEditTarget(pool, PM101, "L-001"))!;
    expect(t.learner).toEqual({ learner_id: "L-001", name: "Test Learner", timezone: "Asia/Kolkata", status: "active" });
    expect(t.rows.map((r) => r.module_id).sort()).toEqual(["M1", "M2", "M3"]);
    expect(t.rows.find((r) => r.module_id === "M3")!.assessment_score).toBe("0.80");
    expect(t.certificates).toHaveLength(1);
  });
});

describe("T-19 applying an edit: name, score, percentage override", () => {
  it("a name edit changes the learner and audits who, what and why, in one transaction", async () => {
    await seed(PASSING());
    await edit({ name: "New Name" }, ADMIN, "legal name");
    expect((await learner()).name).toBe("New Name");
    const a = (await pool.query("SELECT actor, action, old, new, reason FROM audit_log WHERE action='edit_name'")).rows[0];
    expect(a).toEqual({ actor: "admin@example.test", action: "edit_name", old: { name: "Test Learner" }, new: { name: "New Name" }, reason: "legal name" });
  });

  it("a name edit with an active certificate reissues it: SAME id, version 2, new name", async () => {
    await seed(PASSING());
    await issueFor();
    await edit({ name: "New Name" });
    expect(await certs()).toEqual([
      { certificate_id: "CERT-AAAA-AAAA-AAAA-AAAA", version: 2, status: "active", learner_name: "New Name", score_hundredths: 80, revoked_reason: null },
    ]);
    expect(await auditActions()).toEqual(["edit_name", "certificate_reissue"]);
  });

  it("a percentage edit is stored as an override on the enrollment and changes nothing else", async () => {
    await seed(PASSING());
    await issueFor();
    await edit({ percentage: "0" });
    expect((await pool.query("SELECT percentage_override FROM enrollments")).rows[0].percentage_override).toBe(0);
    expect((await certs())[0]).toMatchObject({ status: "active", version: 1 });
  });

  it("a no-op edit writes nothing", async () => {
    await seed(PASSING());
    const before = (await pool.query("SELECT count(*)::int AS n FROM audit_log")).rows[0].n;
    await edit({ name: "Test Learner" });
    expect((await pool.query("SELECT count(*)::int AS n FROM audit_log")).rows[0].n).toBe(before);
  });
});

describe("T-20 a score edit moves the certificate", () => {
  it("raising the score to exactly 0.70 issues a certificate", async () => {
    await seed(PASSING("0.50"));
    await edit({ score: "0.70" });
    const c = await certs();
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ status: "active", version: 1, score_hundredths: 70 });
    expect((await pool.query("SELECT score_hundredths FROM module_progress WHERE module_id='M3'")).rows[0].score_hundredths).toBe(70);
  });

  it("lowering the score below 0.70 revokes the active certificate with that reason", async () => {
    await seed(PASSING());
    await issueFor();
    await edit({ score: "0.69" });
    expect((await certs())[0]).toMatchObject({ status: "revoked", revoked_reason: "below pass mark" });
    expect(await auditActions()).toEqual(["edit_score", "certificate_revoke"]);
  });

  it("an earlier certificate was revoked and the learner now passes: a new certificate, the old stays revoked", async () => {
    await seed(PASSING("0.40"));
    await issueFor();
    await pool.query("UPDATE certificates SET status='revoked', revoked_reason='below pass mark', revoked_at=now()");
    await edit({ score: "0.85" });
    const c = await certs();
    expect(c).toHaveLength(2);
    expect(c.filter((x) => x.status === "active")).toHaveLength(1);
  });
});

describe("status edits and the database guard (O5, D11)", () => {
  it("withdrawing revokes the active certificate with reason withdrawn", async () => {
    await seed(PASSING());
    await issueFor();
    await edit({ status: "withdrawn" });
    expect((await learner()).status).toBe("withdrawn");
    expect((await certs())[0]).toMatchObject({ status: "revoked", revoked_reason: "withdrawn" });
  });

  it("an admin reactivation works only through the explicit override, and the audit keeps the reason", async () => {
    await seed(PASSING());
    await edit({ status: "withdrawn" });
    await edit({ status: "active" }, ADMIN, "refund reversed");
    expect((await learner()).status).toBe("active");
    const a = (await pool.query("SELECT reason, old, new FROM audit_log WHERE action='edit_status' ORDER BY id DESC LIMIT 1")).rows[0];
    expect(a).toEqual({ reason: "refund reversed", old: { status: "withdrawn" }, new: { status: "active" } });
  });

  it("the override does not stay on: after the edit a plain UPDATE is refused again", async () => {
    await seed(PASSING());
    await edit({ status: "withdrawn" });
    await edit({ status: "active" }, ADMIN, "r");
    await pool.query("UPDATE learners SET status='withdrawn'");
    expect(await failure(pool.query("UPDATE learners SET status='active'"))).toMatch(/withdrawn/i);
  });
});

describe("authorization and atomicity", () => {
  it("a non-admin actor is refused before anything is written", async () => {
    await seed(PASSING());
    await issueFor();
    const t = (await loadEditTarget(pool, PM101, "L-001"))!;
    const plan = planAdminEdit(PM101, t, { name: "Evil" }, ADMIN, "r", newId);
    if (!plan.ok) throw new Error("plan");
    const msg = await failure(applyAdminEdit(pool, { courseId: "PM-101", learnerId: "L-001", actor: { id: "x", role: "learner" }, plan }));
    expect(msg).toMatch(/forbidden/i);
    expect((await learner()).name).toBe("Test Learner");
  });

  it("a plan that breaks a database rule half-way rolls everything back", async () => {
    await seed(PASSING());
    await issueFor();
    const t = (await loadEditTarget(pool, PM101, "L-001"))!;
    const plan = planAdminEdit(PM101, t, { name: "New Name" }, ADMIN, "r", newId);
    if (!plan.ok || plan.certificate.type !== "reissue") throw new Error("plan");
    plan.certificate.certificate.score_hundredths = 500; // break the certificate check after the name update
    const before = (await pool.query("SELECT count(*)::int AS n FROM audit_log")).rows[0].n;
    expect(await failure(applyAdminEdit(pool, { courseId: "PM-101", learnerId: "L-001", actor: ADMIN, plan }))).toMatch(/score|check/i);
    expect((await learner()).name).toBe("Test Learner");
    expect((await certs())[0].version).toBe(1);
    expect((await pool.query("SELECT count(*)::int AS n FROM audit_log")).rows[0].n).toBe(before);
  });

  it("a stale plan is refused: the certificate changed since the plan was made", async () => {
    await seed(PASSING());
    await issueFor();
    const t = (await loadEditTarget(pool, PM101, "L-001"))!;
    const plan = planAdminEdit(PM101, t, { name: "From Plan" }, ADMIN, "r", newId);
    if (!plan.ok) throw new Error("plan");
    await edit({ name: "Someone Else First" }); // bumps the certificate to version 2
    expect(await failure(applyAdminEdit(pool, { courseId: "PM-101", learnerId: "L-001", actor: ADMIN, plan }))).toMatch(/changed|stale/i);
    expect((await learner()).name).toBe("Someone Else First");
  });

  it("two admins applying plans made from the same state at the same moment: one wins, one is stale, never two active certificates", async () => {
    await seed(PASSING());
    await issueFor();
    const t = (await loadEditTarget(pool, PM101, "L-001"))!;
    const planA = planAdminEdit(PM101, t, { name: "Name A" }, ADMIN, "r", newId);
    const planB = planAdminEdit(PM101, t, { name: "Name B" }, ADMIN, "r", newId);
    if (!planA.ok || !planB.ok) throw new Error("plan");
    const go = async (plan: typeof planA) => {
      try {
        await applyAdminEdit(pool, { courseId: "PM-101", learnerId: "L-001", actor: ADMIN, plan });
        return "ok";
      } catch (e) {
        return (e as Error).message;
      }
    };
    const results = await Promise.all([go(planA), go(planB)]);
    expect(results.filter((r) => r === "ok")).toHaveLength(1);
    expect(results.filter((r) => /stale/i.test(r))).toHaveLength(1);
    const c = await certs();
    expect(c.filter((x) => x.status === "active")).toHaveLength(1);
    expect(c[0].version).toBe(2);
    expect(c[0].learner_name).toBe((await learner()).name);
  });
});

describe("stale and concurrent edits with no certificate involved (each guard on its own)", () => {
  it("a name plan made before another admin renamed the learner is refused, even with no certificate", async () => {
    await seed(PASSING());
    const t = (await loadEditTarget(pool, PM101, "L-001"))!;
    const plan = planAdminEdit(PM101, t, { name: "From Plan" }, ADMIN, "r", newId);
    if (!plan.ok) throw new Error("plan");
    await edit({ name: "Someone Else First" });
    expect(await failure(applyAdminEdit(pool, { courseId: "PM-101", learnerId: "L-001", actor: ADMIN, plan }))).toMatch(/stale/i);
    expect((await learner()).name).toBe("Someone Else First");
    expect((await pool.query("SELECT count(*)::int AS n FROM audit_log WHERE action='edit_name'")).rows[0].n).toBe(1);
  });

  it("two admins renaming the same learner at the same moment: exactly one wins, the other is told it is stale, one audit entry", async () => {
    await seed(PASSING());
    const t = (await loadEditTarget(pool, PM101, "L-001"))!;
    const planA = planAdminEdit(PM101, t, { name: "Name A" }, ADMIN, "r", newId);
    const planB = planAdminEdit(PM101, t, { name: "Name B" }, ADMIN, "r", newId);
    if (!planA.ok || !planB.ok) throw new Error("plan");
    const go = async (plan: typeof planA) => {
      try {
        await applyAdminEdit(pool, { courseId: "PM-101", learnerId: "L-001", actor: ADMIN, plan });
        return "ok";
      } catch (e) {
        return (e as Error).message;
      }
    };
    const results = await Promise.all([go(planA), go(planB)]);
    expect(results.filter((r) => r === "ok")).toHaveLength(1);
    expect(results.filter((r) => /stale/i.test(r))).toHaveLength(1);
    expect((await pool.query("SELECT count(*)::int AS n FROM audit_log WHERE action='edit_name'")).rows[0].n).toBe(1);
  });

  it("the learner row is locked: an edit waits for a writer in progress and then sees its result, so no update is lost", async () => {
    await seed(PASSING());
    const t = (await loadEditTarget(pool, PM101, "L-001"))!;
    const plan = planAdminEdit(PM101, t, { name: "From Plan" }, ADMIN, "r", newId);
    if (!plan.ok) throw new Error("plan");

    // Another writer is part-way through renaming the same learner and has not committed yet.
    const holder = await pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("UPDATE learners SET name = 'Holder' WHERE learner_id = 'L-001'");
      const applying = applyAdminEdit(pool, { courseId: "PM-101", learnerId: "L-001", actor: ADMIN, plan }).then(
        () => "ok",
        (e: Error) => e.message,
      );
      await new Promise((r) => setTimeout(r, 500)); // let the edit reach its first read of the learner row
      await holder.query("COMMIT");
      // With the lock the edit read the row AFTER the holder committed, saw the new name and refused. Without it,
      // it read the old name, passed its check, waited at the UPDATE, then silently overwrote 'Holder'.
      expect(await applying).toMatch(/stale/i);
    } finally {
      holder.release();
    }
    expect((await learner()).name).toBe("Holder");
  });

  it("a certificate plan made before a score edit cannot overwrite the newer score (version guard alone)", async () => {
    await seed(PASSING());
    await issueFor();
    const t = (await loadEditTarget(pool, PM101, "L-001"))!;
    const nameOnly = planAdminEdit(PM101, t, { name: "Renamed" }, ADMIN, "r", newId);
    if (!nameOnly.ok) throw new Error("plan");
    await edit({ score: "0.90" }); // certificate becomes version 2 with score 90; the name is unchanged
    expect(await failure(applyAdminEdit(pool, { courseId: "PM-101", learnerId: "L-001", actor: ADMIN, plan: nameOnly }))).toMatch(/stale/i);
    expect((await certs())[0]).toMatchObject({ version: 2, score_hundredths: 90, learner_name: "Test Learner" });
  });
});

describe("revoking by hand (F-04)", () => {
  it("an admin revokes with a reason and it is audited", async () => {
    await seed(PASSING());
    await issueFor();
    await revokeCertificateAdmin(pool, { certificateId: "CERT-AAAA-AAAA-AAAA-AAAA", actor: ADMIN, reason: "issued in error" });
    expect((await certs())[0]).toMatchObject({ status: "revoked", revoked_reason: "issued in error" });
    expect(await auditActions()).toEqual(["certificate_revoke"]);
  });

  it("non-admin, missing reason, unknown id and already revoked are all refused", async () => {
    await seed(PASSING());
    await issueFor();
    const id = "CERT-AAAA-AAAA-AAAA-AAAA";
    expect(await failure(revokeCertificateAdmin(pool, { certificateId: id, actor: { id: "x", role: "learner" }, reason: "r" }))).toMatch(/forbidden/);
    expect(await failure(revokeCertificateAdmin(pool, { certificateId: id, actor: ADMIN, reason: " " }))).toMatch(/reason/);
    expect(await failure(revokeCertificateAdmin(pool, { certificateId: "CERT-ZZZZ-ZZZZ-ZZZZ-ZZZZ", actor: ADMIN, reason: "r" }))).toMatch(/not found/);
    await revokeCertificateAdmin(pool, { certificateId: id, actor: ADMIN, reason: "once" });
    expect(await failure(revokeCertificateAdmin(pool, { certificateId: id, actor: ADMIN, reason: "twice" }))).toMatch(/already revoked/);
  });
});
