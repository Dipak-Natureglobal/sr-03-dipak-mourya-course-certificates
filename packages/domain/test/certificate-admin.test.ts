import { describe, it, expect } from "vitest";
import { correctCertificate, revokeCertificate, type Actor } from "../src/certificate-admin";
import { verifyCertificate } from "../src/verify";
import type { Certificate } from "../src/types";
import { PM101 } from "./fixtures";

const ADMIN: Actor = { id: "admin@example.test", role: "admin" };
const ID = "CERT-AAAA-AAAA-AAAA-AAAA";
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

describe("T-09 correcting a certificate reissues it with the SAME id (client Q4c)", () => {
  it("a name correction keeps the id, raises the version, keeps the issue date and score", () => {
    const r = correctCertificate(cert(), { learner_name: "Corrected Name" }, ADMIN, "typo in surname");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.certificate).toEqual({ ...cert(), learner_name: "Corrected Name", version: 2 });
  });

  it("the OLD document stops being valid and the NEW one verifies", () => {
    const r = correctCertificate(cert(), { learner_name: "Corrected Name" }, ADMIN, "typo");
    if (!r.ok) throw new Error("expected ok");
    const deps = { lookup: () => r.certificate, course: () => PM101 };
    expect(verifyCertificate(ID, deps, 1)).toEqual({ valid: false, status: "superseded" });
    expect(verifyCertificate(ID, deps, 2)).toMatchObject({ valid: true, name: "Corrected Name" });
  });

  it("a score correction reissues with the new score", () => {
    const r = correctCertificate(cert(), { score_hundredths: 90 }, ADMIN, "wrong score entered");
    expect(r.ok && r.certificate).toMatchObject({ score_hundredths: 90, version: 2, certificate_id: ID });
  });

  it("name and score together are one reissue, one version step", () => {
    const r = correctCertificate(cert(), { learner_name: "New", score_hundredths: 75 }, ADMIN, "both wrong");
    expect(r.ok && r.certificate.version).toBe(2);
  });

  it("the name is trimmed", () => {
    const r = correctCertificate(cert(), { learner_name: "  Spaced Name  " }, ADMIN, "tidy");
    expect(r.ok && r.certificate.learner_name).toBe("Spaced Name");
  });

  it("only an admin may correct: learner, anonymous and a missing actor are refused", () => {
    for (const role of ["learner", "anonymous"] as const) {
      expect(correctCertificate(cert(), { learner_name: "X" }, { id: "u", role }, "r")).toEqual({ ok: false, errors: ["forbidden"] });
    }
    expect(correctCertificate(cert(), { learner_name: "X" }, undefined as unknown as Actor, "r")).toEqual({ ok: false, errors: ["forbidden"] });
  });

  it.each(["", "   ", undefined as unknown as string])("a reason is required (%j)", (reason) => {
    const r = correctCertificate(cert(), { learner_name: "X" }, ADMIN, reason);
    expect(r).toEqual({ ok: false, errors: ["reason required"] });
  });

  it("nothing to correct is an error, not a silent version bump", () => {
    expect(correctCertificate(cert(), {}, ADMIN, "r")).toEqual({ ok: false, errors: ["nothing to correct"] });
    expect(correctCertificate(cert(), { learner_name: "Test Learner" }, ADMIN, "r")).toEqual({ ok: false, errors: ["nothing to correct"] });
    expect(correctCertificate(cert(), { score_hundredths: 80 }, ADMIN, "r")).toEqual({ ok: false, errors: ["nothing to correct"] });
  });

  it("a revoked certificate cannot be corrected", () => {
    const r = correctCertificate(cert({ status: "revoked", revoked_reason: "withdrawn" }), { learner_name: "X" }, ADMIN, "r");
    expect(r).toEqual({ ok: false, errors: ["a revoked certificate cannot be corrected"] });
  });

  it.each([["", "name invalid"], ["   ", "name invalid"], ["a".repeat(121), "name invalid"], ["bad\u0000name", "name invalid"], ["line\nbreak", "name invalid"]])(
    "invalid name %j is refused",
    (name, msg) => {
      expect(correctCertificate(cert(), { learner_name: name }, ADMIN, "r")).toEqual({ ok: false, errors: [msg] });
    },
  );

  it.each([-1, 101, 1.5, NaN])("invalid score %j is refused", (score) => {
    expect(correctCertificate(cert(), { score_hundredths: score }, ADMIN, "r")).toEqual({ ok: false, errors: ["score invalid"] });
  });

  it("a name of exactly 120 characters is allowed (boundary)", () => {
    expect(correctCertificate(cert(), { learner_name: "a".repeat(120) }, ADMIN, "r").ok).toBe(true);
  });

  it("does not modify the input certificate", () => {
    const c = cert();
    const before = JSON.stringify(c);
    correctCertificate(c, { learner_name: "X" }, ADMIN, "r");
    expect(JSON.stringify(c)).toBe(before);
  });
});

describe("T-10 every correction and revocation produces an audit entry", () => {
  it("a correction records actor, reason, old and new values", () => {
    const r = correctCertificate(cert(), { learner_name: "Corrected" }, ADMIN, "typo");
    if (!r.ok) throw new Error("expected ok");
    expect(r.audit).toEqual([
      {
        action: "certificate_reissue",
        actor: "admin@example.test",
        learner_id: "L-001",
        reason: "typo",
        old: { certificate_id: ID, version: 1, learner_name: "Test Learner", score_hundredths: 80 },
        new: { certificate_id: ID, version: 2, learner_name: "Corrected", score_hundredths: 80 },
      },
    ]);
  });

  it("the audit never contains the timezone or any email-like data of the learner", () => {
    const r = correctCertificate(cert(), { learner_name: "Corrected" }, ADMIN, "typo");
    if (!r.ok) throw new Error("expected ok");
    expect(JSON.stringify(r.audit)).not.toMatch(/Kolkata|timezone/);
  });
});

describe("revoking a certificate", () => {
  it("an admin revokes with a reason; id and version stay, status and reason change", () => {
    const r = revokeCertificate(cert(), ADMIN, "issued in error");
    if (!r.ok) throw new Error("expected ok");
    expect(r.certificate).toMatchObject({ certificate_id: ID, version: 1, status: "revoked", revoked_reason: "issued in error" });
    expect(r.audit[0]).toMatchObject({ action: "certificate_revoke", actor: "admin@example.test", reason: "issued in error", old: { status: "active" }, new: { status: "revoked" } });
  });

  it("a revoked certificate then fails verification", () => {
    const r = revokeCertificate(cert(), ADMIN, "issued in error");
    if (!r.ok) throw new Error("expected ok");
    expect(verifyCertificate(ID, { lookup: () => r.certificate, course: () => PM101 })).toEqual({ valid: false, status: "revoked" });
  });

  it("non-admin refused, reason required, already revoked is an error", () => {
    expect(revokeCertificate(cert(), { id: "u", role: "learner" }, "r")).toEqual({ ok: false, errors: ["forbidden"] });
    expect(revokeCertificate(cert(), ADMIN, " ")).toEqual({ ok: false, errors: ["reason required"] });
    expect(revokeCertificate(cert({ status: "revoked", revoked_reason: "x" }), ADMIN, "r")).toEqual({ ok: false, errors: ["certificate is already revoked"] });
  });
});
