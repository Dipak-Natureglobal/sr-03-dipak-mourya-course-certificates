import type { Certificate, CourseDefinition, RawRow } from "./types";
import { evaluateEligibility } from "./eligibility";

// F-02: decide which certificates to issue or revoke. Pure: the caller loads learners and existing
// certificates, applies the actions in one transaction, and writes the audit.
// Rules: DEC-006/008 (pass mark 70, score on the certificate, none for withdrawn learners),
// D2 (a withdrawn learner's certificate is revoked automatically; ASSUMPTION pending client B2),
// D10 (a score that drops below the pass mark revokes), D16 (unresolved version: hold, never guess).

export interface CertLearner {
  learner_id: string;
  name: string;
  timezone: string;
  status: "active" | "withdrawn";
  rows: RawRow[];
}

export type CertAction =
  | { type: "issue"; certificate: Certificate }
  | { type: "revoke"; certificate_id: string; learner_id: string; reason: string }
  | { type: "hold"; learner_id: string; reason: string }
  | { type: "needs-admin"; learner_id: string; reason: string };

export interface CertPlan {
  actions: CertAction[];
  summary: { issued: number; revoked: number; held: number; needsAdmin: number; unchanged: number };
}

const MAX_ID_ATTEMPTS = 5;

/** Next id from `newId` that is not in `used`. Fails loudly after 5 tries; the database unique key is the last guard. */
export function allocateCertificateId(newId: () => string, used: Iterable<string>): string {
  const taken = new Set(used);
  for (let i = 0; i < MAX_ID_ATTEMPTS; i++) {
    const candidate = newId();
    if (!taken.has(candidate)) return candidate;
  }
  throw new Error("could not generate a unique certificate id");
}

export function planCertificates(
  course: CourseDefinition,
  learners: CertLearner[],
  existing: Certificate[],
  newId: () => string,
): CertPlan {
  const actions: CertAction[] = [];
  const summary = { issued: 0, revoked: 0, held: 0, needsAdmin: 0, unchanged: 0 };
  const usedIds = new Set(existing.map((c) => c.certificate_id));

  for (const l of learners) {
    if (l.rows.length === 0) continue;

    const mine = existing.filter((c) => c.learner_id === l.learner_id && c.course_id === course.course_id);
    const active = mine.find((c) => c.status === "active");
    const ev = l.status === "withdrawn" ? ({ eligible: false, reason: "withdrawn", version: null } as const) : evaluateEligibility(course, l.rows);

    if (!ev.eligible && ev.reason === "version unresolved") {
      actions.push({ type: "hold", learner_id: l.learner_id, reason: "version unresolved" });
      summary.held++;
      continue;
    }

    if (!ev.eligible) {
      if (active) {
        actions.push({ type: "revoke", certificate_id: active.certificate_id, learner_id: l.learner_id, reason: ev.reason! });
        summary.revoked++;
      }
      continue;
    }

    if (active) {
      summary.unchanged++;
      continue;
    }
    if (mine.length > 0) {
      actions.push({ type: "needs-admin", learner_id: l.learner_id, reason: "certificate was revoked; reissue is an admin action" });
      summary.needsAdmin++;
      continue;
    }

    const id = allocateCertificateId(newId, usedIds);
    usedIds.add(id);

    actions.push({
      type: "issue",
      certificate: {
        certificate_id: id,
        learner_id: l.learner_id,
        course_id: course.course_id,
        version: 1,
        learner_name: l.name,
        timezone: l.timezone,
        issued_at_ms: ev.completedAtMs!,
        score_hundredths: ev.scoreHundredths!,
        status: "active",
      },
    });
    summary.issued++;
  }
  return { actions, summary };
}
