import { inject } from "vitest";
import pg from "pg";
import { migrate } from "../src/db/migrate";
import { seedCourse } from "../src/db/course";
import { PM101 } from "../../../packages/domain/test/fixtures";

export { PM101 };

/** A pool on a brand new, empty schema with migrations applied and PM-101 seeded. Tests never share state. */
export async function freshDb(opts: { seed?: boolean } = {}): Promise<pg.Pool> {
  const pool = new pg.Pool({ connectionString: inject("dbUrl"), max: 10 });
  await pool.query("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
  await migrate(pool);
  if (opts.seed !== false) await seedCourse(pool, PM101);
  return pool;
}

/** Run a statement and return the error message, or null when it succeeded. */
export async function failure(p: Promise<unknown>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

export async function addLearner(pool: pg.Pool, id = "L-001", status = "active") {
  await pool.query("INSERT INTO learners(learner_id, name, timezone, status) VALUES ($1, 'Test Learner', 'Asia/Kolkata', $2)", [id, status]);
  await pool.query("INSERT INTO enrollments(learner_id, course_id, enrolled_version) VALUES ($1, 'PM-101', 1)", [id]);
}
