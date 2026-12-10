import type pg from "pg";
import type { ImportPlan } from "@sr03/domain";

export interface ApplyImportInput {
  courseId: string;
  actor: string;
  filename?: string;
  plan: ImportPlan;
  malformed: { line: number; reason: string }[];
}

/**
 * Apply an import plan in ONE transaction: learners, enrollments, progress, audit and the run summary.
 * Any failure rolls everything back. The SQL is written so a stale or forged plan still cannot break the rules:
 *  - progress only moves forward in time (latest completed_at wins, DEC-005) and a blank score never erases one;
 *  - an existing learner keeps their name and timezone and is never reactivated (D11, also a database trigger).
 */
export async function applyImport(pool: pg.Pool, input: ApplyImportInput): Promise<{ runId: number }> {
  const actor = input.actor.trim();
  if (actor === "") throw new Error("actor is required");

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const run = await client.query("INSERT INTO import_runs(actor, filename, summary, malformed) VALUES ($1,$2,$3,$4) RETURNING id", [
      actor,
      input.filename ?? null,
      JSON.stringify(input.plan.summary),
      JSON.stringify(input.malformed),
    ]);
    const runId = Number(run.rows[0].id);

    for (const l of input.plan.learners) {
      await client.query(
        `INSERT INTO learners(learner_id, name, timezone, status) VALUES ($1,$2,$3,$4)
         ON CONFLICT (learner_id) DO UPDATE SET status = CASE WHEN EXCLUDED.status = 'withdrawn' THEN 'withdrawn' ELSE learners.status END`,
        [l.learner_id, l.name, l.timezone, l.status],
      );
      await client.query(
        "INSERT INTO enrollments(learner_id, course_id, enrolled_version) VALUES ($1,$2,$3) ON CONFLICT (learner_id, course_id) DO NOTHING",
        [l.learner_id, input.courseId, Number(l.enrolled_version)],
      );
    }

    for (const c of input.plan.changes) {
      await client.query(
        `INSERT INTO module_progress(learner_id, course_id, module_id, completed_at, score_hundredths) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (learner_id, course_id, module_id) DO UPDATE
           SET completed_at = EXCLUDED.completed_at,
               score_hundredths = COALESCE(EXCLUDED.score_hundredths, module_progress.score_hundredths)
         WHERE module_progress.completed_at <= EXCLUDED.completed_at`,
        [c.learner_id, input.courseId, c.module_id, new Date(c.completed_at_ms), c.score_hundredths],
      );
    }

    for (const a of input.plan.audit) {
      await client.query(
        "INSERT INTO audit_log(actor, action, learner_id, module_id, old, new, reason, import_run_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
        [
          actor,
          a.type,
          a.learner_id,
          a.module_id ?? null,
          a.old === undefined ? null : JSON.stringify(a.old),
          a.new === undefined ? null : JSON.stringify(a.new),
          a.reason ?? null,
          runId,
        ],
      );
    }

    await client.query("COMMIT");
    return { runId };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}
