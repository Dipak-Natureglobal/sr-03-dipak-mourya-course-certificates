import type { CourseDefinition, Progress, RawRow } from "./types";

/**
 * Progress % from mandatory modules of the given version only (DEC-008).
 * Optional modules, M9-style unknown modules and the export's pct_complete never count.
 * A module is completed when a row for it carries a completed_at. Duplicates count once.
 * Floored so nobody shows 100% before they are done.
 */
export function computeProgress(course: CourseDefinition, version: string, rows: RawRow[]): Progress {
  const def = course.versions[version];
  if (!def) return { percent: 0, completedMandatory: 0, totalMandatory: 0 };

  const mandatory = def.modules.filter((m) => m.mandatory).map((m) => m.id);
  const done = new Set(rows.filter((r) => r.completed_at.trim() !== "").map((r) => r.module_id));
  const completedMandatory = mandatory.filter((id) => done.has(id)).length;
  const totalMandatory = mandatory.length;
  const percent = totalMandatory === 0 ? 0 : Math.floor((completedMandatory * 100) / totalMandatory);
  return { percent, completedMandatory, totalMandatory };
}
