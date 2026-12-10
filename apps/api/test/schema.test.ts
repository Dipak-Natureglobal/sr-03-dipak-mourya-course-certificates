import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { migrate } from "../src/db/migrate";
import { addLearner, failure, freshDb } from "./helpers";

let pool: pg.Pool;
beforeEach(async () => {
  await pool?.end();
  pool = await freshDb();
});
afterAll(async () => pool?.end());

const cert = (id: string, over: Record<string, unknown> = {}) => {
  const v = { id, learner: "L-001", status: "active", reason: null, ...over };
  return pool.query(
    `INSERT INTO certificates(certificate_id, learner_id, course_id, version, learner_name, timezone, issued_at, score_hundredths, status, revoked_reason, revoked_at)
     VALUES ($1,$2,'PM-101',1,'Test Learner','Asia/Kolkata', now(), 80, $3, $4, CASE WHEN $3 = 'revoked' THEN now() END)`,
    [v.id, v.learner, v.status, v.reason],
  );
};

describe("migrations", () => {
  it("running the migrations twice is safe and records each file once", async () => {
    const again = await migrate(pool);
    expect(again).toEqual([]);
    const { rows } = await pool.query("SELECT count(*)::int AS n FROM schema_migrations");
    expect(rows[0].n).toBeGreaterThanOrEqual(1);
  });
});

describe("learners: rules enforced at the database boundary (DEC-007)", () => {
  it.each(["X-1", "L-1", "L-0001", "l-001", ""])("rejects learner id %j", async (id) => {
    expect(await failure(pool.query("INSERT INTO learners VALUES ($1,'N','UTC','active')", [id]))).toMatch(/learner_id|check/i);
  });

  it("rejects an empty or blank name and an unknown status", async () => {
    expect(await failure(pool.query("INSERT INTO learners VALUES ('L-001','   ','UTC','active')"))).not.toBeNull();
    expect(await failure(pool.query("INSERT INTO learners VALUES ('L-001','N','UTC','paused')"))).not.toBeNull();
  });

  it("a withdrawn learner cannot be reactivated by an ordinary statement (D11)", async () => {
    await addLearner(pool, "L-001", "withdrawn");
    const msg = await failure(pool.query("UPDATE learners SET status='active' WHERE learner_id='L-001'"));
    expect(msg).toMatch(/withdrawn/i);
    const { rows } = await pool.query("SELECT status FROM learners WHERE learner_id='L-001'");
    expect(rows[0].status).toBe("withdrawn");
  });

  it("an admin path can reactivate only by setting the explicit override inside its own transaction (O5)", async () => {
    await addLearner(pool, "L-001", "withdrawn");
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SET LOCAL app.allow_reactivation = 'on'");
      await c.query("UPDATE learners SET status='active' WHERE learner_id='L-001'");
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    expect((await pool.query("SELECT status FROM learners WHERE learner_id='L-001'")).rows[0].status).toBe("active");
    // the override does not leak to the next statement on the pool
    await pool.query("UPDATE learners SET status='withdrawn' WHERE learner_id='L-001'");
    expect(await failure(pool.query("UPDATE learners SET status='active' WHERE learner_id='L-001'"))).toMatch(/withdrawn/i);
  });

  it("an active learner can be withdrawn", async () => {
    await addLearner(pool);
    await pool.query("UPDATE learners SET status='withdrawn' WHERE learner_id='L-001'");
  });
});

describe("module_progress", () => {
  const insert = (score: unknown, module = "M3", learner = "L-001") =>
    pool.query("INSERT INTO module_progress(learner_id, course_id, module_id, completed_at, score_hundredths) VALUES ($1,'PM-101',$2, now(), $3)", [learner, module, score]);

  it.each([[0], [70], [100], [null]])("accepts score %j", async (s) => {
    await addLearner(pool);
    await insert(s);
  });

  it.each([[101], [-1], [1000]])("rejects score %j (0 to 100 only)", async (s) => {
    await addLearner(pool);
    expect(await failure(insert(s))).toMatch(/score|check/i);
  });

  it("one row per learner, course and module (DEC-005 key)", async () => {
    await addLearner(pool);
    await insert(80);
    expect(await failure(insert(90))).toMatch(/duplicate|unique/i);
  });

  it("progress for an unknown learner is rejected", async () => {
    expect(await failure(insert(80, "M3", "L-999"))).toMatch(/foreign key/i);
  });
});

describe("courses are data (client: add courses later without a rebuild)", () => {
  it("a version has at most one assessment module", async () => {
    const msg = await failure(pool.query("UPDATE course_modules SET is_assessment = true WHERE course_id='PM-101' AND version=1 AND module_id='M2'"));
    expect(msg).toMatch(/duplicate|unique/i);
  });

  it("an assessment module must be mandatory", async () => {
    const msg = await failure(pool.query("UPDATE course_modules SET is_assessment = true WHERE course_id='PM-101' AND version=1 AND module_id='M4'"));
    expect(msg).toMatch(/check|assessment/i);
  });
});

describe("certificates", () => {
  const A = "CERT-AAAA-AAAA-AAAA-AAAA";
  const B = "CERT-BBBB-BBBB-BBBB-BBBB";
  beforeEach(async () => {
    await addLearner(pool);
  });

  it("accepts a well-formed active certificate", async () => {
    await cert(A);
  });

  it.each(["CERT-1", "cert-aaaa-aaaa-aaaa-aaaa", "CERT-AAAA-AAAA-AAAA-AAAI", "XXXX-AAAA-AAAA-AAAA-AAAA", "1"])("rejects certificate id %j", async (id) => {
    expect(await failure(cert(id))).toMatch(/certificate_id|check/i);
  });

  it("certificate ids are unique", async () => {
    await cert(A);
    await addLearner(pool, "L-002");
    expect(await failure(cert(A, { learner: "L-002" }))).toMatch(/duplicate|unique/i);
  });

  it("a learner has at most one ACTIVE certificate per course", async () => {
    await cert(A);
    expect(await failure(cert(B))).toMatch(/duplicate|unique/i);
  });

  it("a new active certificate is allowed once the old one is revoked", async () => {
    await cert(A, { status: "revoked", reason: "withdrawn" });
    await cert(B);
  });

  it("a revoked certificate must carry a reason, an active one must not", async () => {
    expect(await failure(cert(A, { status: "revoked", reason: null }))).toMatch(/check|revoked/i);
    expect(await failure(cert(B, { status: "active", reason: "x" }))).toMatch(/check|revoked/i);
  });

  it("score on a certificate is 0 to 100", async () => {
    await cert(A);
    expect(await failure(pool.query("UPDATE certificates SET score_hundredths = 101"))).toMatch(/score|check/i);
  });
});

describe("audit_log is append-only (T-21)", () => {
  const add = () => pool.query("INSERT INTO audit_log(actor, action, learner_id, reason) VALUES ('tester','test','L-001','because') RETURNING id");

  it("accepts an insert", async () => {
    await add();
  });

  it("an actor and an action are required", async () => {
    expect(await failure(pool.query("INSERT INTO audit_log(actor, action) VALUES ('', 'x')"))).not.toBeNull();
    expect(await failure(pool.query("INSERT INTO audit_log(actor, action) VALUES ('x', '')"))).not.toBeNull();
  });

  it("UPDATE, DELETE and TRUNCATE are all refused", async () => {
    await add();
    expect(await failure(pool.query("UPDATE audit_log SET reason='changed'"))).toMatch(/append-only/i);
    expect(await failure(pool.query("DELETE FROM audit_log"))).toMatch(/append-only/i);
    expect(await failure(pool.query("TRUNCATE audit_log"))).toMatch(/append-only/i);
    expect((await pool.query("SELECT count(*)::int AS n FROM audit_log")).rows[0].n).toBe(1);
  });
});
