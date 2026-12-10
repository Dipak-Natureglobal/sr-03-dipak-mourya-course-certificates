// Fixtures mirror starter/course.json (PM-101). Fictional data only.
// is_assessment is the D1 data flag: M3 (v1), M5 (v2), M7 (v3).
import type { CourseDefinition, RawRow } from "../src/types";

export const PM101: CourseDefinition = {
  course_id: "PM-101",
  title: "Practical Project Management",
  current_version: 3,
  versions: {
    "1": {
      modules: [
        { id: "M1", mandatory: true },
        { id: "M2", mandatory: true },
        { id: "M3", mandatory: true, is_assessment: true },
        { id: "M4", mandatory: false },
      ],
    },
    "2": {
      modules: [
        { id: "M1", mandatory: true },
        { id: "M2", mandatory: true },
        { id: "M5", mandatory: true, is_assessment: true },
        { id: "M4", mandatory: false },
        { id: "M6", mandatory: false },
      ],
    },
    "3": {
      modules: [
        { id: "M1", mandatory: true },
        { id: "M2", mandatory: true },
        { id: "M5", mandatory: true },
        { id: "M7", mandatory: true, is_assessment: true },
        { id: "M4", mandatory: false },
        { id: "M6", mandatory: false },
      ],
    },
  },
};

// Build one export row with sensible defaults. Override any field.
export function row(overrides: Partial<RawRow> = {}): RawRow {
  return {
    learner_id: "L-001",
    learner_name: "Test Learner",
    timezone: "Asia/Kolkata",
    enrolled_version: "1",
    module_id: "M1",
    completed_at: "2026-11-01T10:00:00Z",
    assessment_score: "",
    pct_complete: "100",
    enrollment_status: "active",
    ...overrides,
  };
}
