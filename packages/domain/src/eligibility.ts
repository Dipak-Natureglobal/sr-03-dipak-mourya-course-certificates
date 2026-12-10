import type { CourseDefinition, EligibilityResult, RawRow } from "./types";
import { earliestEnrolledVersion } from "./enrollment";
import { parseScore } from "./validation";
import { parseTimestamp } from "./time";

/** Pass mark: 70% of the 0..1 score, as whole hundredths (client Q1, DEC-008, D6). */
export const PASS_MARK_HUNDREDTHS = 70;

/**
 * Certificate eligibility for one learner in one course (F-02):
 *  withdrawn -> never; else all mandatory modules done AND final assessment score >= 0.70.
 * The final assessment is the module flagged is_assessment in the course data (D1).
 * Score used = the latest assessment row that has a score (D5).
 * Rows must already have passed validateRow (excluded and rejected rows are the caller's job).
 */
export function evaluateEligibility(course: CourseDefinition, rows: RawRow[]): EligibilityResult {
  const version = earliestEnrolledVersion(rows);

  // Withdrawal is permanent, so any withdrawn row blocks, whatever the version says.
  if (rows.some((r) => r.enrollment_status === "withdrawn")) {
    return { eligible: false, reason: "withdrawn", version };
  }
  if (version === null) return { eligible: false, reason: "version unresolved", version };

  const def = course.versions[version];
  if (!def) return { eligible: false, reason: "version unresolved", version };

  const done = new Set(rows.filter((r) => r.completed_at.trim() !== "").map((r) => r.module_id));
  const mandatoryDone = def.modules.filter((m) => m.mandatory).every((m) => done.has(m.id));
  if (!mandatoryDone) return { eligible: false, reason: "mandatory module incomplete", version };

  const assessment = def.modules.find((m) => m.is_assessment);
  if (!assessment) return { eligible: false, reason: "score missing", version };

  const scored = rows
    .filter((r) => r.module_id === assessment.id && r.assessment_score.trim() !== "")
    .map((r) => ({ r, t: parseTimestamp(r.completed_at, r.timezone) ?? -Infinity }))
    .sort((a, b) => b.t - a.t);
  if (scored.length === 0) return { eligible: false, reason: "score missing", version };

  const parsed = parseScore(scored[0].r.assessment_score);
  if (!parsed.ok) return { eligible: false, reason: "score invalid", version };
  if (parsed.hundredths < PASS_MARK_HUNDREDTHS) {
    return { eligible: false, reason: "below pass mark", version, scoreHundredths: parsed.hundredths };
  }

  // D4: the issue date is the latest completion among the mandatory modules. For the assessment it is
  // the time of the scored row that decided the result. Optional modules never move the date.
  const latest = new Map<string, number>();
  for (const r of rows) {
    const t = parseTimestamp(r.completed_at, r.timezone);
    if (t === null || r.completed_at.trim() === "") continue;
    if (r.module_id === assessment.id && r !== scored[0].r) continue;
    latest.set(r.module_id, Math.max(latest.get(r.module_id) ?? -Infinity, t));
  }
  const completedAtMs = Math.max(...def.modules.filter((m) => m.mandatory).map((m) => latest.get(m.id) ?? -Infinity));
  return { eligible: true, version, scoreHundredths: parsed.hundredths, completedAtMs };
}
