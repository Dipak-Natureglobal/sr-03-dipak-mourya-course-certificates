import { describe, it, expect } from "vitest";
import { planCertificates, type CertLearner } from "../src/certificate";
import type { Certificate } from "../src/types";
import { PM101, row } from "./fixtures";

// Version 1: M1, M2, M3 mandatory (M3 is the assessment). M4 optional.
const PASS = "0.80";
const rowsFor = (over: Record<string, string> = {}, score = PASS) => [
  row({ module_id: "M1", completed_at: "2026-11-01T10:00:00Z", ...over }),
  row({ module_id: "M2", completed_at: "2026-11-03T10:00:00Z", ...over }),
  row({ module_id: "M3", assessment_score: score, completed_at: "2026-11-05T10:00:00Z", ...over }),
];
const learner = (over: Partial<CertLearner> = {}): CertLearner => ({
  learner_id: "L-001",
  name: "Test Learner",
  timezone: "Asia/Kolkata",
  status: "active",
  rows: rowsFor(),
  ...over,
});
const cert = (over: Partial<Certificate> = {}): Certificate => ({
  certificate_id: "CERT-AAAA-AAAA-AAAA-AAAA",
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
let n = 0;
const ids = () => `CERT-${String(++n).padStart(4, "0")}-0000-0000-0000`;

describe("T-04 issuing: exactly one certificate per eligible learner", () => {
  it("an eligible learner with no certificate gets one issue action with the full record", () => {
    const plan = planCertificates(PM101, [learner()], [], () => "CERT-1111-1111-1111-1111");
    expect(plan.actions).toEqual([
      {
        type: "issue",
        certificate: {
          certificate_id: "CERT-1111-1111-1111-1111",
          learner_id: "L-001",
          course_id: "PM-101",
          version: 1,
          learner_name: "Test Learner",
          timezone: "Asia/Kolkata",
          issued_at_ms: Date.parse("2026-11-05T10:00:00Z"),
          score_hundredths: 80,
          status: "active",
        },
      },
    ]);
    expect(plan.summary).toMatchObject({ issued: 1 });
  });

  it("score exactly 0.70 is issued, 0.69 is not (boundary)", () => {
    expect(planCertificates(PM101, [learner({ rows: rowsFor({}, "0.70") })], [], ids).summary.issued).toBe(1);
    expect(planCertificates(PM101, [learner({ rows: rowsFor({}, "0.69") })], [], ids).summary.issued).toBe(0);
  });

  it("applying the plan and planning again issues nothing (idempotent)", () => {
    const first = planCertificates(PM101, [learner()], [], ids);
    const issued = first.actions.flatMap((a) => (a.type === "issue" ? [a.certificate] : []));
    const second = planCertificates(PM101, [learner()], issued, ids);
    expect(second.actions).toEqual([]);
    expect(second.summary.unchanged).toBe(1);
  });

  it("D4: the issue date is the last required step, not an optional module completed later", () => {
    const rows = [...rowsFor(), row({ module_id: "M4", completed_at: "2026-12-20T10:00:00Z" })];
    const plan = planCertificates(PM101, [learner({ rows })], [], ids);
    const issued = plan.actions[0];
    expect(issued.type === "issue" && issued.certificate.issued_at_ms).toBe(Date.parse("2026-11-05T10:00:00Z"));
  });

  it("D4: the issue date is the latest of the mandatory modules, whichever one it is", () => {
    const rows = [
      row({ module_id: "M1", completed_at: "2026-11-09T10:00:00Z" }),
      row({ module_id: "M2", completed_at: "2026-11-03T10:00:00Z" }),
      row({ module_id: "M3", assessment_score: "0.90", completed_at: "2026-11-05T10:00:00Z" }),
    ];
    const a = planCertificates(PM101, [learner({ rows })], [], ids).actions[0];
    expect(a.type === "issue" && a.certificate.issued_at_ms).toBe(Date.parse("2026-11-09T10:00:00Z"));
  });

  it("D5: the certificate carries the latest assessment score", () => {
    const rows = [...rowsFor({}, "0.50"), row({ module_id: "M3", assessment_score: "0.95", completed_at: "2026-11-08T10:00:00Z" })];
    const a = planCertificates(PM101, [learner({ rows })], [], ids).actions[0];
    expect(a.type === "issue" && a.certificate.score_hundredths).toBe(95);
  });

  it("two eligible learners get different certificate ids", () => {
    const l2 = learner({ learner_id: "L-002", rows: rowsFor({ learner_id: "L-002" }) });
    const plan = planCertificates(PM101, [learner(), l2], [], ids);
    const got = plan.actions.map((a) => (a.type === "issue" ? a.certificate.certificate_id : ""));
    expect(new Set(got).size).toBe(2);
  });

  it("retries when the generated id is already taken, and fails loudly if it cannot find a free one", () => {
    const taken = cert({ learner_id: "L-999", certificate_id: "CERT-AAAA-AAAA-AAAA-AAAA" });
    const seq = ["CERT-AAAA-AAAA-AAAA-AAAA", "CERT-BBBB-BBBB-BBBB-BBBB"];
    const a = planCertificates(PM101, [learner()], [taken], () => seq.shift()!).actions[0];
    expect(a.type === "issue" && a.certificate.certificate_id).toBe("CERT-BBBB-BBBB-BBBB-BBBB");
    expect(() => planCertificates(PM101, [learner()], [taken], () => "CERT-AAAA-AAAA-AAAA-AAAA")).toThrow(/unique certificate id/);
  });

  it("the same id is not given to two learners in one run", () => {
    const l2 = learner({ learner_id: "L-002", rows: rowsFor({ learner_id: "L-002" }) });
    const seq = ["CERT-CCCC-CCCC-CCCC-CCCC", "CERT-CCCC-CCCC-CCCC-CCCC", "CERT-DDDD-DDDD-DDDD-DDDD"];
    const got = planCertificates(PM101, [learner(), l2], [], () => seq.shift()!).actions.map((a) => (a.type === "issue" ? a.certificate.certificate_id : ""));
    expect(got).toEqual(["CERT-CCCC-CCCC-CCCC-CCCC", "CERT-DDDD-DDDD-DDDD-DDDD"]);
  });

  it("does not call the id generator when nobody is issued", () => {
    let calls = 0;
    planCertificates(PM101, [learner({ rows: rowsFor({}, "0.10") })], [], () => `CERT-${++calls}`);
    expect(calls).toBe(0);
  });

  it("does not modify its inputs", () => {
    const l = learner();
    const c = [cert({ learner_id: "L-050" })];
    const before = JSON.stringify([l, c]);
    planCertificates(PM101, [l], c, ids);
    expect(JSON.stringify([l, c])).toBe(before);
  });

  it("no learners gives an empty plan", () => {
    expect(planCertificates(PM101, [], [], ids).actions).toEqual([]);
  });

  it("a learner with no rows is ignored without error", () => {
    expect(planCertificates(PM101, [learner({ rows: [] })], [], ids).actions).toEqual([]);
  });
});

describe("T-05 withdrawn learners: never issued; certificate revoked automatically (D2, ASSUMPTION pending client B2)", () => {
  it("complete, passing and withdrawn: no certificate", () => {
    const plan = planCertificates(PM101, [learner({ status: "withdrawn" })], [], ids);
    expect(plan.actions).toEqual([]);
  });

  it("withdrawn in the export rows alone also blocks issue", () => {
    const plan = planCertificates(PM101, [learner({ rows: rowsFor({ enrollment_status: "withdrawn" }) })], [], ids);
    expect(plan.summary.issued).toBe(0);
  });

  it("withdrawn learner with an active certificate: revoke it, reason withdrawn", () => {
    const plan = planCertificates(PM101, [learner({ status: "withdrawn" })], [cert()], ids);
    expect(plan.actions).toEqual([{ type: "revoke", certificate_id: "CERT-AAAA-AAAA-AAAA-AAAA", learner_id: "L-001", reason: "withdrawn" }]);
    expect(plan.summary.revoked).toBe(1);
  });

  it("an already revoked certificate of a withdrawn learner is left alone", () => {
    const plan = planCertificates(PM101, [learner({ status: "withdrawn" })], [cert({ status: "revoked", revoked_reason: "withdrawn" })], ids);
    expect(plan.actions).toEqual([]);
  });

  it("withdrawal is permanent: a withdrawn learner with fresh passing rows is still never issued", () => {
    const plan = planCertificates(PM101, [learner({ status: "withdrawn", rows: rowsFor({}, "1") })], [], ids);
    expect(plan.summary.issued).toBe(0);
  });
});

describe("T-06 ineligible learners: no certificate; a score that drops revokes it (D10)", () => {
  it.each([
    ["0.69", "below pass mark"],
    ["", "score missing"],
    ["abc", "score invalid"],
    ["1.01", "score invalid"],
  ])("score %j: nothing issued", (score) => {
    expect(planCertificates(PM101, [learner({ rows: rowsFor({}, score) })], [], ids).actions).toEqual([]);
  });

  it("a missing mandatory module: nothing issued", () => {
    const rows = rowsFor().filter((r) => r.module_id !== "M2");
    expect(planCertificates(PM101, [learner({ rows })], [], ids).actions).toEqual([]);
  });

  it("active certificate but the score is now below pass mark: revoke with that reason", () => {
    const plan = planCertificates(PM101, [learner({ rows: rowsFor({}, "0.40") })], [cert()], ids);
    expect(plan.actions).toEqual([{ type: "revoke", certificate_id: "CERT-AAAA-AAAA-AAAA-AAAA", learner_id: "L-001", reason: "below pass mark" }]);
  });

  it("active certificate but the score is now missing: revoke with that reason", () => {
    const a = planCertificates(PM101, [learner({ rows: rowsFor({}, "") })], [cert()], ids).actions[0];
    expect(a).toMatchObject({ type: "revoke", reason: "score missing" });
  });
});

describe("hold and admin cases: never guess", () => {
  const tied = [
    row({ enrolled_version: "1", module_id: "M1", completed_at: "2026-11-01T10:00:00Z" }),
    row({ enrolled_version: "2", module_id: "M2", completed_at: "2026-11-01T10:00:00Z" }),
  ];

  it("unresolved version: hold, no issue", () => {
    const plan = planCertificates(PM101, [learner({ rows: tied })], [], ids);
    expect(plan.actions).toEqual([{ type: "hold", learner_id: "L-001", reason: "version unresolved" }]);
    expect(plan.summary.held).toBe(1);
  });

  it("unresolved version with an existing active certificate: hold, and do NOT revoke", () => {
    const plan = planCertificates(PM101, [learner({ rows: tied })], [cert()], ids);
    expect(plan.actions).toEqual([{ type: "hold", learner_id: "L-001", reason: "version unresolved" }]);
  });

  it("eligible but an earlier certificate was revoked: no automatic reissue, flag for an admin", () => {
    const plan = planCertificates(PM101, [learner()], [cert({ status: "revoked", revoked_reason: "admin" })], ids);
    expect(plan.actions).toEqual([{ type: "needs-admin", learner_id: "L-001", reason: "certificate was revoked; reissue is an admin action" }]);
    expect(plan.summary.issued).toBe(0);
  });

  it("a certificate for another course does not block issuing for this one", () => {
    const other = cert({ course_id: "OTHER-1", certificate_id: "CERT-EEEE-EEEE-EEEE-EEEE" });
    expect(planCertificates(PM101, [learner()], [other], ids).summary.issued).toBe(1);
  });
});
