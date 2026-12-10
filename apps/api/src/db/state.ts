import type { ExistingState } from "@sr03/domain";
import type { Queryable } from "./types";

/** The stored state the import planner needs, for one course. */
export async function loadExistingState(db: Queryable, courseId: string): Promise<ExistingState> {
  const learners = await db.query(
    `SELECT l.learner_id, l.name, l.timezone, l.status, e.enrolled_version
       FROM learners l JOIN enrollments e ON e.learner_id = l.learner_id AND e.course_id = $1
      ORDER BY l.learner_id`,
    [courseId],
  );
  const records = await db.query(
    "SELECT learner_id, module_id, completed_at, score_hundredths FROM module_progress WHERE course_id = $1 ORDER BY learner_id, module_id",
    [courseId],
  );
  return {
    learners: learners.rows.map((r) => ({
      learner_id: r.learner_id,
      name: r.name,
      timezone: r.timezone,
      enrolled_version: String(r.enrolled_version),
      status: r.status,
    })),
    records: records.rows.map((r) => ({
      learner_id: r.learner_id,
      module_id: r.module_id,
      completed_at_ms: (r.completed_at as Date).getTime(),
      score_hundredths: r.score_hundredths,
    })),
  };
}
