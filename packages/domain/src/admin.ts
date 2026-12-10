import type { Certificate, CourseDefinition, RawRow } from "./types";
import { evaluateEligibility } from "./eligibility";
import { earliestEnrolledVersion } from "./enrollment";
import { parseScore } from "./validation";
import { parseTimestamp } from "./time";
import { allocateCertificateId } from "./certificate";
import { cleanName, correctCertificate, hasReason, isAdmin, revokeCertificate, type Actor, type AdminAuditEntry } from "./certificate-admin";

// F-09: the admin edit dialog (name, score, percentage, status). Pure: it decides what changes, which
// certificate action follows, and what to audit. The caller applies it in one transaction.
// Rules: D10 (score edit moves the certificate; percentage never decides eligibility; every edit audited with a
// reason), O5 (only an admin may undo a withdrawal), D2 (withdrawn revokes), D5 (latest scored row).

export interface EditTarget {
  learner: { learner_id: string; name: string; timezone: string; status: "active" | "withdrawn" };
  rows: RawRow[];
  /** All certificates of this learner for this course, any status. */
  certificates: Certificate[];
}

export interface AdminEdit {
  name?: string;
  /** Assessment score as the export writes it, e.g. "0.70". */
  score?: string;
  /** Integer 0 to 100. Stored as an override, never used for eligibility. */
  percentage?: string;
  status?: "active" | "withdrawn";
}

export type CertificateEffect =
  | { type: "none" }
  | { type: "issue"; certificate: Certificate }
  | { type: "reissue"; certificate: Certificate }
  | { type: "revoke"; certificate_id: string; reason: string };

export type AdminEditPlan =
  | {
      ok: true;
      noop: boolean;
      learner: { name?: string; status?: "active" | "withdrawn" };
      score?: { module_id: string; hundredths: number };
      percentageOverride?: number;
      /** True when a withdrawn learner is set active: the database needs its explicit admin override. */
      reactivation: boolean;
      certificate: CertificateEffect;
      audit: AdminAuditEntry[];
    }
  | { ok: false; errors: string[] };

const fmt = (h: number) => `${Math.floor(h / 100)}.${String(h % 100).padStart(2, "0")}`;

export function planAdminEdit(
  course: CourseDefinition,
  target: EditTarget,
  edit: AdminEdit,
  actor: Actor,
  reason: string,
  newId: () => string,
): AdminEditPlan {
  if (!isAdmin(actor)) return { ok: false, errors: ["forbidden"] };

  const errors: string[] = [];
  if (!hasReason(reason)) errors.push("reason required");

  const given = (["name", "score", "percentage", "status"] as const).filter((k) => edit[k] !== undefined);
  if (given.length === 0) errors.push("no changes given");

  let name: string | undefined;
  if (edit.name !== undefined) {
    const n = cleanName(edit.name);
    if (n === null) errors.push("name invalid");
    else name = n;
  }
  let hundredths: number | undefined;
  if (edit.score !== undefined) {
    const s = parseScore(edit.score);
    if (!s.ok) errors.push("score invalid");
    else hundredths = s.hundredths;
  }
  let percentage: number | undefined;
  if (edit.percentage !== undefined) {
    if (!/^\d{1,3}$/.test(edit.percentage) || Number(edit.percentage) > 100) errors.push("percentage invalid");
    else percentage = Number(edit.percentage);
  }
  if (edit.status !== undefined && edit.status !== "active" && edit.status !== "withdrawn") errors.push("status invalid");
  if (errors.length) return { ok: false, errors };

  const { learner } = target;
  const why = reason.trim();
  const entry = (e: Omit<AdminAuditEntry, "actor" | "learner_id" | "reason">): AdminAuditEntry => ({ ...e, actor: actor.id, learner_id: learner.learner_id, reason: why });
  const audit: AdminAuditEntry[] = [];
  const out: { name?: string; status?: "active" | "withdrawn" } = {};

  // ---- score: applies to the latest scored assessment row (D5) ----
  let rows = target.rows;
  let scorePlan: { module_id: string; hundredths: number } | undefined;
  let scoreChanged = false;
  if (hundredths !== undefined) {
    const version = earliestEnrolledVersion(target.rows);
    if (version === null) return { ok: false, errors: ["version unresolved"] };
    const assessment = course.versions[version]?.modules.find((m) => m.is_assessment);
    const latest = target.rows
      .filter((r) => assessment && r.module_id === assessment.id && r.assessment_score.trim() !== "")
      .map((r) => ({ r, t: parseTimestamp(r.completed_at, r.timezone) ?? -Infinity }))
      .sort((a, b) => b.t - a.t)[0]?.r;
    if (!assessment || !latest) return { ok: false, errors: ["no assessment record to edit"] };

    const old = parseScore(latest.assessment_score);
    const oldH = old.ok ? old.hundredths : null;
    if (oldH !== hundredths) {
      scoreChanged = true;
      scorePlan = { module_id: assessment.id, hundredths };
      rows = target.rows.map((r) => (r === latest ? { ...r, assessment_score: fmt(hundredths) } : r));
      audit.push(entry({ action: "edit_score", module_id: assessment.id, old: { score_hundredths: oldH }, new: { score_hundredths: hundredths } }));
    }
  }

  // ---- name ----
  let nameChanged = false;
  if (name !== undefined && name !== learner.name) {
    nameChanged = true;
    out.name = name;
    audit.push(entry({ action: "edit_name", old: { name: learner.name }, new: { name } }));
  }

  // ---- percentage override: recorded only ----
  if (percentage !== undefined) {
    audit.push(entry({ action: "edit_percentage", new: { percentage_override: percentage } }));
  }

  // ---- status ----
  const newStatus = edit.status ?? learner.status;
  const statusChanged = newStatus !== learner.status;
  const reactivation = statusChanged && learner.status === "withdrawn" && newStatus === "active";
  if (statusChanged) {
    out.status = newStatus;
    audit.push(entry({ action: "edit_status", old: { status: learner.status }, new: { status: newStatus } }));
  }

  // ---- certificate effect (D10) ----
  let certificate: CertificateEffect = { type: "none" };
  const active = target.certificates.find((c) => c.status === "active");
  const ev = newStatus === "withdrawn" ? ({ eligible: false, reason: "withdrawn" } as const) : evaluateEligibility(course, rows);
  const holding = !ev.eligible && ev.reason === "version unresolved";

  if (!holding) {
    if (!ev.eligible) {
      if (active) {
        const r = revokeCertificate(active, actor, `${ev.reason}`);
        if (r.ok) {
          certificate = { type: "revoke", certificate_id: active.certificate_id, reason: `${ev.reason}` };
          audit.push({ ...r.audit[0], reason: why, new: { ...(r.audit[0].new as object), reason: ev.reason } });
        }
      }
    } else if (active) {
      const patch: { learner_name?: string; score_hundredths?: number } = {};
      const finalName = out.name ?? learner.name;
      if (finalName !== active.learner_name) patch.learner_name = finalName;
      if (ev.scoreHundredths !== active.score_hundredths) patch.score_hundredths = ev.scoreHundredths;
      if (Object.keys(patch).length > 0) {
        const r = correctCertificate(active, patch, actor, why);
        if (r.ok) {
          certificate = { type: "reissue", certificate: r.certificate };
          audit.push(...r.audit);
        }
      }
    } else if (scoreChanged && !reactivation) {
      const id = allocateCertificateId(newId, target.certificates.map((c) => c.certificate_id));
      const issued: Certificate = {
        certificate_id: id,
        learner_id: learner.learner_id,
        course_id: course.course_id,
        version: 1,
        learner_name: out.name ?? learner.name,
        timezone: learner.timezone,
        issued_at_ms: ev.completedAtMs!,
        score_hundredths: ev.scoreHundredths!,
        status: "active",
      };
      certificate = { type: "issue", certificate: issued };
      audit.push(entry({ action: "certificate_issue", new: { certificate_id: id, version: 1, score_hundredths: issued.score_hundredths } }));
    }
  }

  const noop = !nameChanged && !scoreChanged && percentage === undefined && !statusChanged;
  return {
    ok: true,
    noop,
    learner: out,
    ...(scorePlan ? { score: scorePlan } : {}),
    ...(percentage !== undefined ? { percentageOverride: percentage } : {}),
    reactivation,
    certificate,
    audit,
  };
}
