import type { CourseDefinition, RawRow, RowValidation } from "./types";
import { isValidTimezone, parseTimestamp } from "./time";

export type ScoreParse = { ok: true; hundredths: number } | { ok: false; reason: "score invalid" };

// Exact decimal 0..1 with at most two decimals: "0", "0.7", "0.70", "1", "1.0", "1.00".
// "70", "1.01", "-1", "0.701", ".5", "abc" are all invalid. (D6: integer hundredths, no float maths.)
const SCORE = /^(?:0(?:\.\d{1,2})?|1(?:\.0{1,2})?)$/;

export function parseScore(text: string): ScoreParse {
  const t = text.trim();
  if (!SCORE.test(t)) return { ok: false, reason: "score invalid" };
  const [whole, frac = ""] = t.split(".");
  const hundredths = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return { ok: true, hundredths };
}

const LEARNER_ID = /^L-\d{3}$/;
const INTEGER = /^-?\d+$/;

/**
 * Validate one export row before it may be written (DEC-007). Never throws.
 * `resolvedVersion` is the learner's enrolled version from the earliest row (Q2). The row's own
 * stamp is unreliable (the export stamps the newest version on later rows), so module membership
 * is checked against the resolved version when given.
 */
export function validateRow(course: CourseDefinition, row: RawRow, resolvedVersion?: string): RowValidation {
  const rejected: string[] = [];
  const warnings: string[] = [];

  if (!LEARNER_ID.test(row.learner_id.trim())) rejected.push("learner id invalid");
  if (row.learner_name.trim() === "") rejected.push("learner name missing");
  if (!isValidTimezone(row.timezone)) rejected.push("timezone invalid");
  if (row.enrollment_status !== "active" && row.enrollment_status !== "withdrawn") {
    rejected.push("status invalid");
  }

  const version = course.versions[row.enrolled_version];
  if (!version) rejected.push("enrolled version unknown");

  if (parseTimestamp(row.completed_at, row.timezone) === null) rejected.push("completed_at invalid");

  // pct_complete is never used (client Q9, DEC-008): progress is recomputed. A bad value must not
  // throw away a good completion row, so it is a warning and the value is dropped.
  const pct = row.pct_complete.trim();
  if (pct !== "") {
    if (!INTEGER.test(pct)) warnings.push("percentage ignored: invalid");
    else if (Number(pct) < 0 || Number(pct) > 100) warnings.push("percentage ignored: out of range");
  }

  // A blank score is valid: only assessment modules need one, and eligibility checks that.
  if (row.assessment_score.trim() !== "") {
    const s = parseScore(row.assessment_score);
    if (!s.ok) rejected.push(s.reason);
  }

  if (rejected.length > 0) return { status: "rejected", reasons: rejected, warnings };

  const checkVersion = resolvedVersion ?? row.enrolled_version;
  const checkDef = course.versions[checkVersion];
  if (checkDef && !checkDef.modules.some((m) => m.id === row.module_id)) {
    return {
      status: "excluded",
      reasons: [`module ${row.module_id} is not in course version ${checkVersion}`],
      warnings,
    };
  }

  return { status: "ok", reasons: [], warnings };
}
