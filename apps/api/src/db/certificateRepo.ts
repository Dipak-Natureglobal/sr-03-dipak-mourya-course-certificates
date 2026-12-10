import type pg from "pg";
import { computeProgress, generateCertificateId, planCertificates, type Certificate, type CertLearner, type CourseDefinition, type RawRow } from "@sr03/domain";

export const fmtScore = (h: number) => `${Math.floor(h / 100)}.${String(h % 100).padStart(2, "0")}`;

export function toCertificate(r: Record<string, unknown>): Certificate {
  return {
    certificate_id: r.certificate_id as string,
    learner_id: r.learner_id as string,
    course_id: r.course_id as string,
    version: r.version as number,
    learner_name: r.learner_name as string,
    timezone: r.timezone as string,
    issued_at_ms: (r.issued_at as Date).getTime(),
    score_hundredths: r.score_hundredths as number,
    status: r.status as "active" | "revoked",
    ...(r.revoked_reason ? { revoked_reason: r.revoked_reason as string } : {}),
  };
}

/** Stored progress turned back into export-shaped rows, so the one set of domain rules decides everything. */
export async function loadRows(db: Pick<pg.Pool, "query">, courseId: string, learnerIds?: string[]): Promise<Map<string, { learner: { name: string; timezone: string; status: "active" | "withdrawn"; enrolled_version: number }; rows: RawRow[] }>> {
  const l = await db.query(
    `SELECT l.learner_id, l.name, l.timezone, l.status, e.enrolled_version FROM learners l
       JOIN enrollments e ON e.learner_id = l.learner_id AND e.course_id = $1
      WHERE ($2::text[] IS NULL OR l.learner_id = ANY($2)) ORDER BY l.learner_id`,
    [courseId, learnerIds ?? null],
  );
  const p = await db.query(
    "SELECT learner_id, module_id, completed_at, score_hundredths FROM module_progress WHERE course_id = $1 AND ($2::text[] IS NULL OR learner_id = ANY($2)) ORDER BY learner_id, module_id",
    [courseId, learnerIds ?? null],
  );
  const out = new Map<string, { learner: { name: string; timezone: string; status: "active" | "withdrawn"; enrolled_version: number }; rows: RawRow[] }>();
  for (const r of l.rows) out.set(r.learner_id, { learner: { name: r.name, timezone: r.timezone, status: r.status, enrolled_version: r.enrolled_version }, rows: [] });
  for (const r of p.rows) {
    const e = out.get(r.learner_id)!;
    e.rows.push({
      learner_id: r.learner_id,
      learner_name: e.learner.name,
      timezone: e.learner.timezone,
      enrolled_version: String(e.learner.enrolled_version),
      module_id: r.module_id,
      completed_at: (r.completed_at as Date).toISOString(),
      assessment_score: r.score_hundredths === null ? "" : fmtScore(r.score_hundredths),
      pct_complete: "",
      enrollment_status: e.learner.status,
    });
  }
  return out;
}

export const progressPercent = (course: CourseDefinition, version: number, rows: RawRow[]) => computeProgress(course, String(version), rows).percent;

/**
 * Issue and revoke certificates for everyone, in ONE transaction under an advisory lock (two imports at once
 * cannot double-issue). Every change is written to the audit log with the acting admin.
 */
export async function syncCertificates(pool: pg.Pool, course: CourseDefinition, actor: string) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(7203002)");
    const data = await loadRows(client, course.course_id);
    const learners: CertLearner[] = [...data.entries()].map(([learner_id, d]) => ({ learner_id, name: d.learner.name, timezone: d.learner.timezone, status: d.learner.status, rows: d.rows }));
    const existing = (await client.query("SELECT * FROM certificates WHERE course_id = $1", [course.course_id])).rows.map(toCertificate);
    const plan = planCertificates(course, learners, existing, () => generateCertificateId());
    for (const a of plan.actions) {
      if (a.type === "issue") {
        const c = a.certificate;
        await client.query(
          `INSERT INTO certificates(certificate_id, learner_id, course_id, version, learner_name, timezone, issued_at, score_hundredths, status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'active')`,
          [c.certificate_id, c.learner_id, c.course_id, c.version, c.learner_name, c.timezone, new Date(c.issued_at_ms), c.score_hundredths],
        );
        await client.query("INSERT INTO audit_log(actor, action, learner_id, new, reason) VALUES ($1,'certificate_issue',$2,$3,'eligible')", [
          actor,
          c.learner_id,
          JSON.stringify({ certificate_id: c.certificate_id, version: 1, score_hundredths: c.score_hundredths }),
        ]);
      } else if (a.type === "revoke") {
        await client.query("UPDATE certificates SET status='revoked', revoked_reason=$2, revoked_at=now() WHERE certificate_id=$1 AND status='active'", [a.certificate_id, a.reason]);
        await client.query("INSERT INTO audit_log(actor, action, learner_id, new, reason) VALUES ($1,'certificate_revoke',$2,$3,$4)", [
          actor,
          a.learner_id,
          JSON.stringify({ certificate_id: a.certificate_id }),
          a.reason,
        ]);
      }
    }
    await client.query("COMMIT");
    return plan.summary;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

/** F-11: a learner withdraws themselves. Permanent, idempotent, revokes the certificate. Returns null if unknown. */
export async function withdrawSelf(pool: pg.Pool, courseId: string, learnerId: string): Promise<{ alreadyWithdrawn: boolean } | null> {
  const actor = `learner:${learnerId}`;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const cur = await client.query("SELECT status FROM learners WHERE learner_id = $1 FOR UPDATE", [learnerId]);
    if (cur.rowCount === 0) {
      await client.query("ROLLBACK");
      return null;
    }
    if (cur.rows[0].status === "withdrawn") {
      await client.query("COMMIT");
      return { alreadyWithdrawn: true };
    }
    await client.query("UPDATE learners SET status = 'withdrawn' WHERE learner_id = $1", [learnerId]);
    await client.query("INSERT INTO audit_log(actor, action, learner_id, old, new, reason) VALUES ($1,'edit_status',$2,$3,$4,'learner withdrawal')", [
      actor,
      learnerId,
      JSON.stringify({ status: "active" }),
      JSON.stringify({ status: "withdrawn" }),
    ]);
    const c = await client.query("UPDATE certificates SET status='revoked', revoked_reason='withdrawn', revoked_at=now() WHERE learner_id=$1 AND course_id=$2 AND status='active' RETURNING certificate_id", [learnerId, courseId]);
    for (const r of c.rows) {
      await client.query("INSERT INTO audit_log(actor, action, learner_id, new, reason) VALUES ($1,'certificate_revoke',$2,$3,'withdrawn')", [actor, learnerId, JSON.stringify({ certificate_id: r.certificate_id })]);
    }
    await client.query("COMMIT");
    return { alreadyWithdrawn: false };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}
