import type pg from "pg";
import {
  isAdmin,
  hasReason,
  revokeCertificate,
  type Actor,
  type AdminEditPlan,
  type Certificate,
  type CourseDefinition,
  type EditTarget,
  type RawRow,
} from "@sr03/domain";

const fmt = (h: number) => `${Math.floor(h / 100)}.${String(h % 100).padStart(2, "0")}`;

type OkPlan = Extract<AdminEditPlan, { ok: true }>;

function toCertificate(r: Record<string, unknown>): Certificate {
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

/** Everything planAdminEdit needs for one learner, rebuilt from storage in export form. */
export async function loadEditTarget(db: Pick<pg.Pool, "query">, course: CourseDefinition, learnerId: string): Promise<EditTarget | null> {
  const l = await db.query(
    `SELECT l.learner_id, l.name, l.timezone, l.status, e.enrolled_version
       FROM learners l JOIN enrollments e ON e.learner_id = l.learner_id AND e.course_id = $2 WHERE l.learner_id = $1`,
    [learnerId, course.course_id],
  );
  if (l.rowCount === 0) return null;
  const lr = l.rows[0];
  const p = await db.query("SELECT module_id, completed_at, score_hundredths FROM module_progress WHERE learner_id = $1 AND course_id = $2 ORDER BY module_id", [learnerId, course.course_id]);
  const rows: RawRow[] = p.rows.map((r) => ({
    learner_id: lr.learner_id,
    learner_name: lr.name,
    timezone: lr.timezone,
    enrolled_version: String(lr.enrolled_version),
    module_id: r.module_id,
    completed_at: (r.completed_at as Date).toISOString(),
    assessment_score: r.score_hundredths === null ? "" : fmt(r.score_hundredths),
    pct_complete: "",
    enrollment_status: lr.status,
  }));
  const c = await db.query("SELECT * FROM certificates WHERE learner_id = $1 AND course_id = $2 ORDER BY issued_at, certificate_id", [learnerId, course.course_id]);
  return {
    learner: { learner_id: lr.learner_id, name: lr.name, timezone: lr.timezone, status: lr.status },
    rows,
    certificates: c.rows.map(toCertificate),
  };
}

const audit = (c: pg.PoolClient, actor: string, learnerId: string, a: { action: string; module_id?: string; old?: unknown; new?: unknown; reason: string }) =>
  c.query("INSERT INTO audit_log(actor, action, learner_id, module_id, old, new, reason) VALUES ($1,$2,$3,$4,$5,$6,$7)", [
    actor,
    a.action,
    learnerId,
    a.module_id ?? null,
    a.old === undefined ? null : JSON.stringify(a.old),
    a.new === undefined ? null : JSON.stringify(a.new),
    a.reason,
  ]);

/**
 * Apply an admin edit plan in ONE transaction. The learner row is locked first, so two admins editing the same learner
 * run one after the other. Before writing, the plan is checked against the current data: if anything it was based on
 * has changed, it is refused as stale (nothing is half-applied).
 */
export async function applyAdminEdit(
  pool: pg.Pool,
  input: { courseId: string; learnerId: string; actor: Actor; plan: AdminEditPlan },
): Promise<{ applied: boolean }> {
  if (!isAdmin(input.actor)) throw new Error("forbidden");
  if (!input.plan.ok) throw new Error("plan is not valid: " + input.plan.errors.join(", "));
  const plan: OkPlan = input.plan;
  if (plan.noop) return { applied: false };

  const actor = input.actor.id;
  const { courseId, learnerId } = input;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const cur = await client.query("SELECT name, status FROM learners WHERE learner_id = $1 FOR UPDATE", [learnerId]);
    if (cur.rowCount === 0) throw new Error("learner not found");

    // ---- staleness: what the plan was based on must still be true ----
    for (const a of plan.audit) {
      const old = a.old as Record<string, unknown> | undefined;
      if (a.action === "edit_name" && old?.name !== cur.rows[0].name) throw new Error("stale plan: the name changed since it was planned");
      if (a.action === "edit_status" && old?.status !== cur.rows[0].status) throw new Error("stale plan: the status changed since it was planned");
      if (a.action === "edit_score") {
        const s = await client.query("SELECT score_hundredths FROM module_progress WHERE learner_id=$1 AND course_id=$2 AND module_id=$3 FOR UPDATE", [learnerId, courseId, a.module_id]);
        if ((s.rows[0]?.score_hundredths ?? null) !== (old?.score_hundredths ?? null)) throw new Error("stale plan: the score changed since it was planned");
      }
    }

    // ---- learner ----
    if (plan.learner.name !== undefined) await client.query("UPDATE learners SET name = $2 WHERE learner_id = $1", [learnerId, plan.learner.name]);
    if (plan.learner.status !== undefined) {
      if (plan.reactivation) await client.query("SET LOCAL app.allow_reactivation = 'on'");
      await client.query("UPDATE learners SET status = $2 WHERE learner_id = $1", [learnerId, plan.learner.status]);
      if (plan.reactivation) await client.query("SET LOCAL app.allow_reactivation = 'off'");
    }
    if (plan.score) {
      await client.query("UPDATE module_progress SET score_hundredths = $4 WHERE learner_id=$1 AND course_id=$2 AND module_id=$3", [learnerId, courseId, plan.score.module_id, plan.score.hundredths]);
    }
    if (plan.percentageOverride !== undefined) {
      await client.query("UPDATE enrollments SET percentage_override = $3 WHERE learner_id=$1 AND course_id=$2", [learnerId, courseId, plan.percentageOverride]);
    }

    // ---- certificate ----
    const eff = plan.certificate;
    if (eff.type === "issue") {
      const c = eff.certificate;
      await client.query(
        `INSERT INTO certificates(certificate_id, learner_id, course_id, version, learner_name, timezone, issued_at, score_hundredths, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'active')`,
        [c.certificate_id, c.learner_id, c.course_id, c.version, c.learner_name, c.timezone, new Date(c.issued_at_ms), c.score_hundredths],
      );
    } else if (eff.type === "reissue") {
      const c = eff.certificate;
      const r = await client.query(
        "UPDATE certificates SET version=$2, learner_name=$3, score_hundredths=$4 WHERE certificate_id=$1 AND status='active' AND version=$2 - 1",
        [c.certificate_id, c.version, c.learner_name, c.score_hundredths],
      );
      if (r.rowCount !== 1) throw new Error("stale plan: the certificate changed since it was planned");
    } else if (eff.type === "revoke") {
      const r = await client.query(
        "UPDATE certificates SET status='revoked', revoked_reason=$2, revoked_at=now() WHERE certificate_id=$1 AND status='active'",
        [eff.certificate_id, eff.reason],
      );
      if (r.rowCount !== 1) throw new Error("stale plan: the certificate changed since it was planned");
    }

    for (const a of plan.audit) await audit(client, actor, learnerId, a);
    await client.query("COMMIT");
    return { applied: true };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

/** F-04: admin revokes one certificate by hand. */
export async function revokeCertificateAdmin(pool: pg.Pool, input: { certificateId: string; actor: Actor; reason: string }): Promise<void> {
  if (!isAdmin(input.actor)) throw new Error("forbidden");
  if (!hasReason(input.reason)) throw new Error("reason required");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const r = await client.query("SELECT * FROM certificates WHERE certificate_id = $1 FOR UPDATE", [input.certificateId]);
    if (r.rowCount === 0) throw new Error("certificate not found");
    const result = revokeCertificate(toCertificate(r.rows[0]), input.actor, input.reason);
    if (!result.ok) throw new Error(result.errors.join(", "));
    await client.query("UPDATE certificates SET status='revoked', revoked_reason=$2, revoked_at=now() WHERE certificate_id=$1", [input.certificateId, input.reason.trim()]);
    for (const a of result.audit) await audit(client, input.actor.id, a.learner_id, a);
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}
