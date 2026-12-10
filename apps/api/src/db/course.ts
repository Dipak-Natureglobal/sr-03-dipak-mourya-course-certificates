import type { CourseDefinition } from "@sr03/domain";
import type { Queryable } from "./types";

/** Store a course definition. Idempotent: re-seeding the same definition changes nothing. */
export async function seedCourse(db: Queryable, course: CourseDefinition): Promise<void> {
  await db.query(
    "INSERT INTO courses(course_id, title, current_version) VALUES ($1,$2,$3) ON CONFLICT (course_id) DO UPDATE SET title = EXCLUDED.title, current_version = EXCLUDED.current_version",
    [course.course_id, course.title, course.current_version],
  );
  for (const [version, def] of Object.entries(course.versions)) {
    for (const [position, m] of def.modules.entries()) {
      await db.query(
        `INSERT INTO course_modules(course_id, version, module_id, position, mandatory, is_assessment) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (course_id, version, module_id) DO UPDATE SET position = EXCLUDED.position, mandatory = EXCLUDED.mandatory, is_assessment = EXCLUDED.is_assessment`,
        [course.course_id, Number(version), m.id, position, m.mandatory, m.is_assessment === true],
      );
    }
  }
}

export async function loadCourse(db: Queryable, courseId: string): Promise<CourseDefinition | null> {
  const c = await db.query("SELECT course_id, title, current_version FROM courses WHERE course_id = $1", [courseId]);
  if (c.rowCount === 0) return null;
  const mods = await db.query(
    "SELECT version, module_id, mandatory, is_assessment FROM course_modules WHERE course_id = $1 ORDER BY version, position",
    [courseId],
  );
  const versions: CourseDefinition["versions"] = {};
  for (const r of mods.rows) {
    const key = String(r.version);
    (versions[key] ??= { modules: [] }).modules.push({
      id: r.module_id,
      mandatory: r.mandatory,
      ...(r.is_assessment ? { is_assessment: true } : {}),
    });
  }
  return { course_id: c.rows[0].course_id, title: c.rows[0].title, current_version: c.rows[0].current_version, versions };
}
