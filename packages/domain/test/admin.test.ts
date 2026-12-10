import { describe, it, expect } from "vitest";
import { planAdminEdit, type EditTarget } from "../src/admin";
import type { Actor } from "../src/certificate-admin";
import type { Certificate } from "../src/types";
import { PM101, row } from "./fixtures";

const ADMIN: Actor = { id: "admin@example.test", role: "admin" };
const ID = "CERT-AAAA-AAAA-AAAA-AAAA";
// Version 1: M1, M2, M3 mandatory; M3 is the assessment.
const rowsFor = (score = "0.80") => [
  row({ module_id: "M1", completed_at: "2026-11-01T10:00:00Z" }),
  row({ module_id: "M2", completed_at: "2026-11-03T10:00:00Z" }),
  row({ module_id: "M3", assessment_score: score, completed_at: "2026-11-05T10:00:00Z" }),
];
const cert = (over: Partial<Certificate> = {}): Certificate => ({
  certificate_id: ID,
  learner_id: "L-001",
  course_id: "PM-101",
  version: 1,
  learner_name: "Test Learner",
  timezone: "Asia/Kolkata",
  issued_at_ms: Date.parse("2026-11-05T10:00:00Z"),
  score_hundredths: 80,
  status: "active",
  ...over,
});
const target = (over: Partial<EditTarget> = {}): EditTarget => ({
  learner: { learner_id: "L-001", name: "Test Learner", timezone: "Asia/Kolkata", status: "active" },
  rows: rowsFor(),
  certificates: [cert()],
  ...over,
});
let n = 0;
const newId = () => `CERT-${String(++n).padStart(4, "0")}-0000-0000-0000`;
const run = (t: EditTarget, edit: Parameters<typeof planAdminEdit>[2], actor: Actor = ADMIN, reason = "correction") =>
  planAdminEdit(PM101, t, edit, actor, reason, newId);
const ok = (r: ReturnType<typeof run>) => {
  if (!r.ok) throw new Error("expected ok, got " + r.errors.join(","));
  return r;
};

describe("authorization and input validation (T-15, T-19)", () => {
  it.each(["learner", "anonymous"] as const)("a %s actor is refused and nothing is planned", (role) => {
    expect(run(target(), { name: "X" }, { id: "u", role })).toEqual({ ok: false, errors: ["forbidden"] });
  });

  it("a missing actor is refused", () => {
    // call the rule directly: the `run` helper has a default actor, which would hide the missing one
    expect(planAdminEdit(PM101, target(), { name: "X" }, undefined as unknown as Actor, "r", newId)).toEqual({ ok: false, errors: ["forbidden"] });
  });

  it.each(["", "  ", undefined as unknown as string])("a reason is required (%j)", (reason) => {
    expect(planAdminEdit(PM101, target(), { name: "X" }, ADMIN, reason, newId)).toEqual({ ok: false, errors: ["reason required"] });
  });

  it.each([
    [{ name: "" }, "name invalid"],
    [{ name: "x".repeat(121) }, "name invalid"],
    [{ name: "a\tb" }, "name invalid"],
    [{ score: "70" }, "score invalid"],
    [{ score: "1.01" }, "score invalid"],
    [{ score: "abc" }, "score invalid"],
    [{ score: "" }, "score invalid"],
    [{ percentage: "101" }, "percentage invalid"],
    [{ percentage: "-1" }, "percentage invalid"],
    [{ percentage: "12.5" }, "percentage invalid"],
    [{ status: "paused" as never }, "status invalid"],
  ])("invalid edit %j gives %j", (edit, msg) => {
    expect(run(target(), edit)).toEqual({ ok: false, errors: [msg] });
  });

  it("several problems are all reported", () => {
    const r = run(target(), { name: "", score: "9", percentage: "500" }, ADMIN, "");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors).toEqual(expect.arrayContaining(["reason required", "name invalid", "score invalid", "percentage invalid"]));
  });

  it("an edit with no fields at all is refused", () => {
    expect(run(target(), {})).toEqual({ ok: false, errors: ["no changes given"] });
  });

  it("an edit that matches the current values is a valid no-op: no change, no audit, no certificate effect", () => {
    const r = ok(run(target(), { name: "Test Learner", status: "active", score: "0.80" }));
    expect(r.noop).toBe(true);
    expect(r.audit).toEqual([]);
    expect(r.certificate).toEqual({ type: "none" });
  });
});

describe("T-19 name edit", () => {
  it("changes the name and writes an audit entry with old, new, actor and reason", () => {
    const r = ok(run(target({ certificates: [] }), { name: "  New Name " }, ADMIN, "legal name"));
    expect(r.learner).toEqual({ name: "New Name" });
    expect(r.audit).toEqual([
      { action: "edit_name", actor: "admin@example.test", learner_id: "L-001", old: { name: "Test Learner" }, new: { name: "New Name" }, reason: "legal name" },
    ]);
    expect(r.certificate).toEqual({ type: "none" });
  });

  it("with an active certificate the name change reissues it: same id, version 2, new name", () => {
    const r = ok(run(target(), { name: "New Name" }));
    expect(r.certificate).toMatchObject({ type: "reissue", certificate: { certificate_id: ID, version: 2, learner_name: "New Name", score_hundredths: 80 } });
    expect(r.audit.map((a) => a.action)).toEqual(["edit_name", "certificate_reissue"]);
  });
});

describe("T-20 score edit moves the certificate (D10)", () => {
  it("raising a failing score to exactly 0.70 issues a certificate (boundary)", () => {
    const r = ok(run(target({ rows: rowsFor("0.50"), certificates: [] }), { score: "0.70" }));
    expect(r.certificate).toMatchObject({ type: "issue", certificate: { learner_id: "L-001", version: 1, score_hundredths: 70, status: "active" } });
    expect(r.score).toEqual({ module_id: "M3", hundredths: 70 });
  });

  it("0.69 does not issue", () => {
    const r = ok(run(target({ rows: rowsFor("0.50"), certificates: [] }), { score: "0.69" }));
    expect(r.certificate).toEqual({ type: "none" });
    expect(r.score).toEqual({ module_id: "M3", hundredths: 69 });
  });

  it("lowering a score below 0.70 revokes the active certificate with that reason", () => {
    const r = ok(run(target(), { score: "0.69" }));
    expect(r.certificate).toEqual({ type: "revoke", certificate_id: ID, reason: "below pass mark" });
    expect(r.audit.map((a) => a.action)).toEqual(["edit_score", "certificate_revoke"]);
  });

  it("changing the score while still passing reissues with the new score (same id, version 2)", () => {
    const r = ok(run(target(), { score: "0.90" }));
    expect(r.certificate).toMatchObject({ type: "reissue", certificate: { certificate_id: ID, version: 2, score_hundredths: 90 } });
  });

  it("the audit shows old and new score", () => {
    const r = ok(run(target(), { score: "0.90" }));
    expect(r.audit[0]).toMatchObject({ action: "edit_score", module_id: "M3", old: { score_hundredths: 80 }, new: { score_hundredths: 90 } });
  });

  it("an earlier certificate was revoked and the learner now passes: a NEW certificate with a new id, old one untouched", () => {
    const revoked = cert({ status: "revoked", revoked_reason: "below pass mark" });
    const r = ok(run(target({ rows: rowsFor("0.40"), certificates: [revoked] }), { score: "0.85" }));
    expect(r.certificate).toMatchObject({ type: "issue" });
    expect(r.certificate.type === "issue" && r.certificate.certificate.certificate_id).not.toBe(ID);
  });

  it("the new id avoids ids already taken", () => {
    const seq = [ID, "CERT-BBBB-BBBB-BBBB-BBBB"];
    const r = planAdminEdit(PM101, target({ rows: rowsFor("0.40"), certificates: [cert({ status: "revoked", revoked_reason: "x" })] }), { score: "0.85" }, ADMIN, "r", () => seq.shift()!);
    expect(r.ok && r.certificate.type === "issue" && r.certificate.certificate.certificate_id).toBe("CERT-BBBB-BBBB-BBBB-BBBB");
  });

  it("a score edit on a withdrawn learner never issues", () => {
    const t = target({ learner: { learner_id: "L-001", name: "Test Learner", timezone: "Asia/Kolkata", status: "withdrawn" }, rows: rowsFor("0.40"), certificates: [] });
    expect(ok(run(t, { score: "0.95" })).certificate).toEqual({ type: "none" });
  });

  it("the edit applies to the latest scored assessment row", () => {
    const rows = [...rowsFor("0.50"), row({ module_id: "M3", assessment_score: "0.60", completed_at: "2026-11-09T10:00:00Z" })];
    const r = ok(run(target({ rows, certificates: [] }), { score: "0.75" }));
    expect(r.audit[0]).toMatchObject({ old: { score_hundredths: 60 }, new: { score_hundredths: 75 } });
  });

  it("no assessment record to edit is an error", () => {
    const rows = rowsFor().filter((r) => r.module_id !== "M3");
    expect(run(target({ rows, certificates: [] }), { score: "0.9" })).toEqual({ ok: false, errors: ["no assessment record to edit"] });
  });

  it("an unresolved version cannot have its score edited", () => {
    const rows = [row({ enrolled_version: "1", module_id: "M1", completed_at: "2026-11-01T10:00:00Z" }), row({ enrolled_version: "2", module_id: "M2", completed_at: "2026-11-01T10:00:00Z" })];
    expect(run(target({ rows, certificates: [] }), { score: "0.9" })).toEqual({ ok: false, errors: ["version unresolved"] });
  });

  it("a held learner's name edit is still allowed and does not revoke", () => {
    const rows = [row({ enrolled_version: "1", module_id: "M1", completed_at: "2026-11-01T10:00:00Z" }), row({ enrolled_version: "2", module_id: "M2", completed_at: "2026-11-01T10:00:00Z" })];
    const r = ok(run(target({ rows }), { name: "New Name" }));
    expect(r.certificate.type).not.toBe("revoke");
  });
});

describe("percentage override never decides eligibility (O3, DEC-006)", () => {
  it("recorded as an override with audit; the active certificate is untouched", () => {
    const r = ok(run(target(), { percentage: "0" }));
    expect(r.percentageOverride).toBe(0);
    expect(r.certificate).toEqual({ type: "none" });
    expect(r.audit).toEqual([expect.objectContaining({ action: "edit_percentage", new: { percentage_override: 0 } })]);
  });

  it("100% on an ineligible learner issues nothing", () => {
    const r = ok(run(target({ rows: rowsFor("0.10"), certificates: [] }), { percentage: "100" }));
    expect(r.certificate).toEqual({ type: "none" });
  });

  it.each([["0"], ["100"]])("boundary %s is accepted", (p) => {
    expect(run(target(), { percentage: p }).ok).toBe(true);
  });
});

describe("status edit (O5, D2, D11)", () => {
  it("active to withdrawn revokes the active certificate with reason withdrawn", () => {
    const r = ok(run(target(), { status: "withdrawn" }));
    expect(r.learner).toEqual({ status: "withdrawn" });
    expect(r.certificate).toEqual({ type: "revoke", certificate_id: ID, reason: "withdrawn" });
    expect(r.reactivation).toBe(false);
  });

  it("withdrawn to active is marked as a reactivation, needs the reason, and issues nothing even if eligible", () => {
    const t = target({ learner: { learner_id: "L-001", name: "Test Learner", timezone: "Asia/Kolkata", status: "withdrawn" }, certificates: [cert({ status: "revoked", revoked_reason: "withdrawn" })] });
    const r = ok(run(t, { status: "active" }, ADMIN, "refund reversed"));
    expect(r.reactivation).toBe(true);
    expect(r.learner).toEqual({ status: "active" });
    expect(r.certificate).toEqual({ type: "none" });
    expect(r.audit[0]).toMatchObject({ action: "edit_status", old: { status: "withdrawn" }, new: { status: "active" }, reason: "refund reversed" });
  });

  it("withdrawn to withdrawn is a no-op", () => {
    const t = target({ learner: { learner_id: "L-001", name: "Test Learner", timezone: "Asia/Kolkata", status: "withdrawn" }, certificates: [] });
    expect(ok(run(t, { status: "withdrawn" })).noop).toBe(true);
  });
});

describe("combined edits and safety", () => {
  it("name and score together make ONE reissue carrying both", () => {
    const r = ok(run(target(), { name: "New Name", score: "0.95" }));
    expect(r.certificate).toMatchObject({ type: "reissue", certificate: { version: 2, learner_name: "New Name", score_hundredths: 95 } });
    expect(r.audit.filter((a) => a.action === "certificate_reissue")).toHaveLength(1);
  });

  it("withdrawing and lowering the score together is one revoke, reason withdrawn", () => {
    const r = ok(run(target(), { status: "withdrawn", score: "0.10" }));
    expect(r.certificate).toEqual({ type: "revoke", certificate_id: ID, reason: "withdrawn" });
  });

  it("every audit entry carries the actor and the reason", () => {
    const r = ok(run(target(), { name: "N", score: "0.95", percentage: "50" }, ADMIN, "bulk fix"));
    for (const a of r.audit) {
      expect(a.actor).toBe("admin@example.test");
      expect(a.reason).toBe("bulk fix");
      expect(a.learner_id).toBe("L-001");
    }
  });

  it("does not modify its inputs", () => {
    const t = target();
    const before = JSON.stringify(t);
    run(t, { name: "N", score: "0.95", status: "withdrawn", percentage: "9" });
    expect(JSON.stringify(t)).toBe(before);
  });
});
