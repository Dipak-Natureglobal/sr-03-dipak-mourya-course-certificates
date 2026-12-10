import { describe, it, expect } from "vitest";
import { verifyCertificate, formatLocalDate, type VerifyDeps } from "../src/verify";
import type { Certificate } from "../src/types";
import { PM101 } from "./fixtures";

const ID = "CERT-AAAA-AAAA-AAAA-AAAA";
const cert = (over: Partial<Certificate> = {}): Certificate => ({
  certificate_id: ID,
  learner_id: "L-001",
  course_id: "PM-101",
  version: 1,
  learner_name: "Test Learner",
  timezone: "Asia/Kolkata",
  issued_at_ms: Date.parse("2026-11-04T20:00:00Z"), // 2026-11-05 01:30 in Asia/Kolkata
  score_hundredths: 80,
  status: "active",
  ...over,
});
const deps = (c?: Certificate): VerifyDeps & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    lookup: (id) => {
      calls.push(id);
      return c && id === c.certificate_id ? c : undefined;
    },
    course: (id) => (id === "PM-101" ? PM101 : undefined),
  };
};

describe("formatLocalDate", () => {
  it("formats the date in the learner's timezone, not UTC", () => {
    expect(formatLocalDate(Date.parse("2026-11-04T20:00:00Z"), "Asia/Kolkata")).toBe("2026-11-05");
    expect(formatLocalDate(Date.parse("2026-11-04T20:00:00Z"), "UTC")).toBe("2026-11-04");
    expect(formatLocalDate(Date.parse("2026-11-04T03:00:00Z"), "America/Los_Angeles")).toBe("2026-11-03");
  });
});

describe("T-07 a valid certificate verifies and shows only name, course and issue date (Q8, Q10)", () => {
  it("returns exactly those fields", () => {
    expect(verifyCertificate(ID, deps(cert()))).toEqual({
      valid: true,
      name: "Test Learner",
      course: "Practical Project Management",
      issue_date: "2026-11-05",
    });
  });

  it("never leaks learner id, score, timezone, version, email or the certificate id's owner", () => {
    const r = verifyCertificate(ID, deps(cert())) as Record<string, unknown>;
    expect(Object.keys(r).sort()).toEqual(["course", "issue_date", "name", "valid"]);
    const text = JSON.stringify(r);
    expect(text).not.toMatch(/L-001|0\.8|80|Kolkata|score|email/i);
  });

  it("accepts lower case and surrounding spaces", () => {
    expect(verifyCertificate("  cert-aaaa-aaaa-aaaa-aaaa  ", deps(cert())).valid).toBe(true);
  });

  it("accepts the version printed on the document when it is the current one", () => {
    expect(verifyCertificate(ID, deps(cert({ version: 2 })), 2).valid).toBe(true);
  });
});

describe("T-08 unknown, revoked, replaced or malformed ids do not verify", () => {
  it("an unknown id is not_found", () => {
    expect(verifyCertificate("CERT-ZZZZ-ZZZZ-ZZZZ-ZZZZ", deps(cert()))).toEqual({ valid: false, status: "not_found" });
  });

  it.each(["", "garbage", "CERT-0000", "' OR 1=1 --", "CERT-AAAA-AAAA-AAAA-AAAI", "../../etc/passwd"])(
    "malformed id %j is not_found and the store is never queried",
    (bad) => {
      const d = deps(cert());
      expect(verifyCertificate(bad, d)).toEqual({ valid: false, status: "not_found" });
      expect(d.calls).toEqual([]);
    },
  );

  it("malformed and unknown look identical, so the response is no oracle", () => {
    expect(verifyCertificate("garbage", deps(cert()))).toEqual(verifyCertificate("CERT-ZZZZ-ZZZZ-ZZZZ-ZZZZ", deps(cert())));
  });

  it("a revoked certificate does not verify and reveals nothing else", () => {
    const r = verifyCertificate(ID, deps(cert({ status: "revoked", revoked_reason: "withdrawn" })));
    expect(r).toEqual({ valid: false, status: "revoked" });
  });

  it("the old document after a reissue (same id, newer version) is superseded", () => {
    const r = verifyCertificate(ID, deps(cert({ version: 2 })), 1);
    expect(r).toEqual({ valid: false, status: "superseded" });
  });

  it("a presented version newer than the stored one is not_found, not valid", () => {
    expect(verifyCertificate(ID, deps(cert({ version: 1 })), 2)).toEqual({ valid: false, status: "not_found" });
  });

  it("revoked wins over a version mismatch", () => {
    expect(verifyCertificate(ID, deps(cert({ version: 2, status: "revoked" })), 1)).toEqual({ valid: false, status: "revoked" });
  });

  it("a certificate whose course no longer exists does not verify", () => {
    expect(verifyCertificate(ID, deps(cert({ course_id: "GONE-1" })))).toEqual({ valid: false, status: "not_found" });
  });

  it.each([0, -1, 1.5, NaN])("an invalid presented version %j is not_found", (v) => {
    expect(verifyCertificate(ID, deps(cert()), v)).toEqual({ valid: false, status: "not_found" });
  });
});
