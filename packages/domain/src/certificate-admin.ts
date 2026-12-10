import type { Certificate } from "./types";

// F-04: admin-only certificate correction and revocation (client Q4c, DEC-008).
// A correction keeps the certificate id and raises `version`, so the old document verifies as
// "superseded" (see verify.ts). Pure: returns the new certificate and the audit entries to write.

export interface Actor {
  id: string;
  role: "admin" | "learner" | "anonymous";
}

export interface AdminAuditEntry {
  action: string;
  actor: string;
  learner_id: string;
  module_id?: string;
  old?: unknown;
  new?: unknown;
  reason: string;
}

export type Failure = { ok: false; errors: string[] };

export const NAME_MAX = 120;

export function isAdmin(actor: Actor | undefined): actor is Actor {
  return !!actor && actor.role === "admin" && typeof actor.id === "string" && actor.id.trim() !== "";
}

export const hasReason = (reason: string | undefined): reason is string => typeof reason === "string" && reason.trim() !== "";

/** Trimmed name, or null when empty, too long, or containing control characters. */
export function cleanName(name: string): string | null {
  if (typeof name !== "string") return null;
  const n = name.trim();
  if (n === "" || n.length > NAME_MAX || /[\u0000-\u001f\u007f]/.test(n)) return null;
  return n;
}

const snapshot = (c: Certificate) => ({
  certificate_id: c.certificate_id,
  version: c.version,
  learner_name: c.learner_name,
  score_hundredths: c.score_hundredths,
});

export function correctCertificate(
  cert: Certificate,
  patch: { learner_name?: string; score_hundredths?: number },
  actor: Actor,
  reason: string,
): { ok: true; certificate: Certificate; audit: AdminAuditEntry[] } | Failure {
  if (!isAdmin(actor)) return { ok: false, errors: ["forbidden"] };
  if (!hasReason(reason)) return { ok: false, errors: ["reason required"] };
  if (cert.status === "revoked") return { ok: false, errors: ["a revoked certificate cannot be corrected"] };

  const errors: string[] = [];
  let name = cert.learner_name;
  let score = cert.score_hundredths;
  if (patch.learner_name !== undefined) {
    const n = cleanName(patch.learner_name);
    if (n === null) errors.push("name invalid");
    else name = n;
  }
  if (patch.score_hundredths !== undefined) {
    const s = patch.score_hundredths;
    if (!Number.isInteger(s) || s < 0 || s > 100) errors.push("score invalid");
    else score = s;
  }
  if (errors.length) return { ok: false, errors };
  if (name === cert.learner_name && score === cert.score_hundredths) return { ok: false, errors: ["nothing to correct"] };

  const next: Certificate = { ...cert, learner_name: name, score_hundredths: score, version: cert.version + 1 };
  return {
    ok: true,
    certificate: next,
    audit: [{ action: "certificate_reissue", actor: actor.id, learner_id: cert.learner_id, old: snapshot(cert), new: snapshot(next), reason: reason.trim() }],
  };
}

export function revokeCertificate(
  cert: Certificate,
  actor: Actor,
  reason: string,
): { ok: true; certificate: Certificate; audit: AdminAuditEntry[] } | Failure {
  if (!isAdmin(actor)) return { ok: false, errors: ["forbidden"] };
  if (!hasReason(reason)) return { ok: false, errors: ["reason required"] };
  if (cert.status === "revoked") return { ok: false, errors: ["certificate is already revoked"] };
  const next: Certificate = { ...cert, status: "revoked", revoked_reason: reason.trim() };
  return {
    ok: true,
    certificate: next,
    audit: [
      {
        action: "certificate_revoke",
        actor: actor.id,
        learner_id: cert.learner_id,
        old: { certificate_id: cert.certificate_id, status: "active" },
        new: { certificate_id: cert.certificate_id, status: "revoked" },
        reason: reason.trim(),
      },
    ],
  };
}
