import type { RawRow } from "./types";
import { parseTimestamp } from "./time";

/**
 * Enrolled version = the version on the learner's earliest row (client Q2, DEC-008).
 * Later rows are stamped with the newest version by an export error, so they are ignored.
 * Compared as real instants, never as text. Returns null when no row can be dated, or when
 * the earliest rows disagree on the version: the learner is held, not guessed (D16).
 */
export function earliestEnrolledVersion(rows: RawRow[]): string | null {
  let earliest = Infinity;
  let versions = new Set<string>();
  for (const r of rows) {
    const t = parseTimestamp(r.completed_at, r.timezone);
    if (t === null) continue;
    if (t < earliest) {
      earliest = t;
      versions = new Set([r.enrolled_version]);
    } else if (t === earliest) {
      versions.add(r.enrolled_version);
    }
  }
  return versions.size === 1 ? [...versions][0] : null;
}
