import { randomBytes } from "node:crypto";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import cookie from "@fastify/cookie";
import type pg from "pg";
import {
  hasReason,
  normalizeCertificateId,
  parseCsv,
  planAdminEdit,
  planImport,
  generateCertificateId,
  verifyCertificate,
  type Actor,
  type AdminEdit,
} from "@sr03/domain";
import { EMAIL_MAX, PASSWORD_MAX, SlidingWindow, hashPassword, sha256, verifyPassword } from "./auth";
import { loadCourse } from "./db/course";
import { loadExistingState } from "./db/state";
import { applyImport } from "./db/importRepo";
import { applyAdminEdit, loadEditTarget, revokeCertificateAdmin } from "./db/adminRepo";
import { fmtScore, loadRows, progressPercent, syncCertificates, toCertificate, withdrawSelf } from "./db/certificateRepo";

/** How the learner proves who they are. Real implementation waits on Brightpath IT (DEC-010/DEC-018); tests use a fake. */
export interface LearnerAuth {
  /** The signed-in learner's id, or null when nobody is signed in. */
  authenticate(req: FastifyRequest): Promise<string | null>;
}

export interface AppOptions {
  pool: pg.Pool;
  courseId: string;
  now?: () => number;
  learnerAuth?: LearnerAuth;
  secureCookies?: boolean;
  scryptCost?: number;
  loginLimit?: { max: number; windowMs: number };
  verifyLimit?: { max: number; windowMs: number };
  trustProxy?: boolean;
}

const SESSION_COOKIE = "sr03_session";
const SESSION_MS = 8 * 3600_000;
const LEARNER_ID = /^L-\d{3}$/;
const CSV_LIMIT = 2 * 1024 * 1024;

const parsePositive = (v: unknown, def: number, max: number): number | null => {
  if (v === undefined) return def;
  if (typeof v !== "string" || !/^\d{1,6}$/.test(v)) return null;
  const n = Number(v);
  return n >= 1 && n <= max ? n : null;
};
const escapeLike = (s: string) => s.replace(/[\\%_]/g, "\\$&");

export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  const { pool, courseId } = opts;
  const now = opts.now ?? Date.now;
  const loginLimit = opts.loginLimit ?? { max: 5, windowMs: 15 * 60_000 };
  const verifyLimit = opts.verifyLimit ?? { max: 60, windowMs: 60_000 };
  const failures = new SlidingWindow(loginLimit.max, loginLimit.windowMs, now);
  const ipFailures = new SlidingWindow(loginLimit.max * 4, loginLimit.windowMs, now);
  const verifyHits = new SlidingWindow(verifyLimit.max, verifyLimit.windowMs, now);
  // A real hash to compare against when the email is unknown, so both failures cost the same time.
  const dummyHash = await hashPassword(randomBytes(16).toString("hex"), opts.scryptCost);

  const app = Fastify({ logger: false, bodyLimit: 64 * 1024, trustProxy: opts.trustProxy ?? false });
  await app.register(cookie);

  app.addContentTypeParser("text/csv", { parseAs: "string", bodyLimit: CSV_LIMIT }, (_req, body, done) => done(null, body));

  app.addHook("onSend", async (req, reply) => {
    reply.header("X-Content-Type-Options", "nosniff");
    if (req.url.startsWith("/api/admin") || req.url.startsWith("/api/learner")) reply.header("Cache-Control", "no-store");
  });

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    const code = err.statusCode ?? 500;
    if (code >= 500) return reply.code(500).send({ error: "internal error" });
    return reply.code(code).send({ error: code === 413 ? "body too large" : "bad request" });
  });

  const course = async () => {
    const c = await loadCourse(pool, courseId);
    if (!c) throw new Error("course not configured");
    return c;
  };

  // ---------------------------------------------------------------- public verification (no login)
  app.get("/api/verify/:id", async (req, reply) => {
    const wait = verifyHits.retryAfter(`ip:${req.ip}`);
    if (wait > 0) return reply.code(429).header("Retry-After", String(wait)).send({ error: "too many requests" });
    verifyHits.record(`ip:${req.ip}`);

    const { id } = req.params as { id: string };
    const v = (req.query as { v?: unknown }).v;
    let presented: number | undefined;
    if (v !== undefined) {
      if (typeof v !== "string" || !/^\d{1,6}$/.test(v)) return { valid: false, status: "not_found" };
      presented = Number(v);
    }
    const norm = normalizeCertificateId(id);
    const row = norm ? (await pool.query("SELECT * FROM certificates WHERE certificate_id = $1", [norm])).rows[0] : undefined;
    const cert = row ? toCertificate(row) : undefined;
    const c = await course();
    return verifyCertificate(id, { lookup: (x) => (cert && cert.certificate_id === x ? cert : undefined), course: () => c }, presented);
  });

  // ---------------------------------------------------------------- admin login (public route, rate limited)
  app.post("/api/admin/login", async (req, reply) => {
    const body = req.body as { email?: unknown; password?: unknown } | null;
    if (!body || typeof body.email !== "string" || typeof body.password !== "string" || body.email.length > EMAIL_MAX || body.password.length > PASSWORD_MAX || body.email.trim() === "" || body.password === "") {
      return reply.code(400).send({ error: "email and password required" });
    }
    const email = body.email.trim().toLowerCase();
    const emailKey = `e:${email}`;
    const ipKey = `i:${req.ip}`;
    const wait = Math.max(failures.retryAfter(emailKey), ipFailures.retryAfter(ipKey));
    if (wait > 0) return reply.code(429).header("Retry-After", String(wait)).send({ error: "too many attempts, try later" });

    // Reserve the attempt BEFORE any await, so a parallel burst cannot all pass the check above. A success undoes it.
    const emailRes = failures.record(emailKey);
    const ipRes = ipFailures.record(ipKey);

    const admin = (await pool.query("SELECT admin_id, password_hash FROM admins WHERE email = $1", [email])).rows[0];
    const ok = await verifyPassword(body.password, admin?.password_hash ?? dummyHash);
    if (!admin || !ok) {
      failures.settle(emailRes);
      ipFailures.settle(ipRes);
      return reply.code(401).send({ error: "invalid email or password" });
    }
    failures.clearSettled(emailKey);
    failures.release(emailKey, emailRes);
    ipFailures.release(ipKey, ipRes);

    const token = randomBytes(32).toString("base64url");
    await pool.query("DELETE FROM sessions WHERE expires_at <= $1", [new Date(now())]);
    await pool.query("INSERT INTO sessions(token_hash, admin_id, expires_at) VALUES ($1,$2,$3)", [sha256(token), admin.admin_id, new Date(now() + SESSION_MS)]);
    reply.setCookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: "strict", secure: opts.secureCookies ?? true, path: "/", maxAge: SESSION_MS / 1000 });
    return { ok: true, email };
  });

  // ---------------------------------------------------------------- everything else under /api/admin needs a session
  await app.register(async (admin) => {
    const sessionOf = new WeakMap<FastifyRequest, { email: string; tokenHash: string }>();
    admin.addHook("onRequest", async (req, reply) => {
      const token = req.cookies[SESSION_COOKIE];
      if (!token || token.length > 200) return reply.code(401).send({ error: "sign in required" });
      const h = sha256(token);
      const r = await pool.query("SELECT a.email FROM sessions s JOIN admins a ON a.admin_id = s.admin_id WHERE s.token_hash = $1 AND s.expires_at > $2", [h, new Date(now())]);
      if (r.rowCount === 0) return reply.code(401).send({ error: "sign in required" });
      sessionOf.set(req, { email: r.rows[0].email, tokenHash: h });
    });
    const actorOf = (req: FastifyRequest): Actor => ({ id: sessionOf.get(req)!.email, role: "admin" });

    admin.post("/api/admin/logout", async (req, reply) => {
      await pool.query("DELETE FROM sessions WHERE token_hash = $1", [sessionOf.get(req)!.tokenHash]);
      reply.clearCookie(SESSION_COOKIE, { path: "/" });
      return { ok: true };
    });

    admin.get("/api/admin/learners", async (req, reply) => {
      const q = req.query as Record<string, unknown>;
      const page = parsePositive(q.page, 1, 1_000_000);
      const pageSize = parsePositive(q.pageSize, 25, 100);
      const search = q.q === undefined ? "" : q.q;
      if (page === null || pageSize === null || typeof search !== "string" || search.length > 100) return reply.code(400).send({ error: "invalid paging or search" });
      const pattern = `%${escapeLike(search.trim())}%`;
      const where = "e.course_id = $1 AND ($2 = '%%' OR l.learner_id ILIKE $2 OR l.name ILIKE $2)";
      const total = Number((await pool.query(`SELECT count(*)::int AS n FROM learners l JOIN enrollments e ON e.learner_id = l.learner_id WHERE ${where}`, [courseId, pattern])).rows[0].n);
      const page_rows = await pool.query(
        `SELECT l.learner_id, l.name, l.status, e.enrolled_version, e.percentage_override,
                c.status AS cert_status, c.version AS cert_version
           FROM learners l JOIN enrollments e ON e.learner_id = l.learner_id
           LEFT JOIN LATERAL (SELECT status, version FROM certificates x WHERE x.learner_id = l.learner_id AND x.course_id = e.course_id
                              ORDER BY (status = 'active') DESC, issued_at DESC LIMIT 1) c ON true
          WHERE ${where} ORDER BY l.learner_id LIMIT $3 OFFSET $4`,
        [courseId, pattern, pageSize, (page - 1) * pageSize],
      );
      const c = await course();
      const data = await loadRows(pool, courseId, page_rows.rows.map((r) => r.learner_id));
      const items = page_rows.rows.map((r) => ({
        learner_id: r.learner_id,
        name: r.name,
        status: r.status,
        enrolled_version: String(r.enrolled_version),
        progress_percent: progressPercent(c, r.enrolled_version, data.get(r.learner_id)?.rows ?? []),
        percentage_override: r.percentage_override,
        certificate: r.cert_status ? { status: r.cert_status, version: r.cert_version } : null,
      }));
      return { items, total, page, pageSize, hasMore: page * pageSize < total };
    });

    admin.get("/api/admin/learners/:id", async (req, reply) => {
      const { id } = req.params as { id: string };
      if (!LEARNER_ID.test(id)) return reply.code(400).send({ error: "invalid learner id" });
      const data = (await loadRows(pool, courseId, [id])).get(id);
      if (!data) return reply.code(404).send({ error: "not found" });
      const cert = (await pool.query("SELECT certificate_id, version, status, score_hundredths, issued_at, revoked_reason FROM certificates WHERE learner_id=$1 AND course_id=$2 ORDER BY (status='active') DESC, issued_at DESC LIMIT 1", [id, courseId])).rows[0];
      const c = await course();
      return {
        learner: { learner_id: id, name: data.learner.name, timezone: data.learner.timezone, status: data.learner.status, enrolled_version: String(data.learner.enrolled_version), progress_percent: progressPercent(c, data.learner.enrolled_version, data.rows) },
        modules: data.rows.map((r) => ({ module_id: r.module_id, completed_at: r.completed_at, score: r.assessment_score === "" ? null : r.assessment_score })),
        certificate: cert ? { certificate_id: cert.certificate_id, version: cert.version, status: cert.status, score: fmtScore(cert.score_hundredths), issued_at: (cert.issued_at as Date).toISOString(), revoked_reason: cert.revoked_reason } : null,
      };
    });

    admin.patch("/api/admin/learners/:id", async (req, reply) => {
      const { id } = req.params as { id: string };
      if (!LEARNER_ID.test(id)) return reply.code(400).send({ error: "invalid learner id" });
      const body = req.body as Record<string, unknown> | null;
      if (!body || typeof body !== "object" || Array.isArray(body)) return reply.code(400).send({ errors: ["body required"] });
      const edit: AdminEdit = {};
      const errors: string[] = [];
      for (const k of ["name", "score", "percentage", "status"] as const) {
        if (body[k] === undefined) continue;
        if (typeof body[k] !== "string") errors.push(`${k} invalid`);
        else (edit as Record<string, string>)[k] = body[k] as string;
      }
      if (body.reason !== undefined && typeof body.reason !== "string") errors.push("reason required");
      if (errors.length) return reply.code(400).send({ errors });

      const c = await course();
      const target = await loadEditTarget(pool, c, id);
      if (!target) return reply.code(404).send({ error: "not found" });
      const actor = actorOf(req);
      const plan = planAdminEdit(c, target, edit, actor, typeof body.reason === "string" ? body.reason : "", () => generateCertificateId());
      if (!plan.ok) return reply.code(400).send({ errors: plan.errors });
      try {
        const r = await applyAdminEdit(pool, { courseId, learnerId: id, actor, plan });
        return { ok: true, applied: r.applied };
      } catch (e) {
        if ((e as Error).message.startsWith("stale plan")) return reply.code(409).send({ error: "the record changed, reload and retry" });
        throw e;
      }
    });

    admin.post("/api/admin/import", async (req, reply) => {
      if (typeof req.body !== "string") return reply.code(400).send({ error: "send the file as text/csv" });
      const parsed = parseCsv(req.body);
      if (!parsed.ok) return reply.code(400).send({ error: parsed.error });
      const c = await course();
      const plan = planImport(c, await loadExistingState(pool, courseId), parsed.rows);
      const actor = actorOf(req).id;
      await applyImport(pool, { courseId, actor, plan, malformed: parsed.malformed });
      const certificates = await syncCertificates(pool, c, actor);
      return { import: plan.summary, certificates, malformed: parsed.malformed };
    });

    admin.post("/api/admin/certificates/:learnerId/revoke", async (req, reply) => {
      const { learnerId } = req.params as { learnerId: string };
      const body = req.body as { reason?: unknown } | null;
      if (!LEARNER_ID.test(learnerId) || !body || typeof body.reason !== "string" || !hasReason(body.reason)) return reply.code(400).send({ error: "learner id and reason required" });
      const cert = (await pool.query("SELECT certificate_id FROM certificates WHERE learner_id=$1 AND course_id=$2 AND status='active'", [learnerId, courseId])).rows[0];
      if (!cert) return reply.code(404).send({ error: "no active certificate" });
      try {
        await revokeCertificateAdmin(pool, { certificateId: cert.certificate_id, actor: actorOf(req), reason: body.reason });
      } catch (e) {
        return reply.code(409).send({ error: (e as Error).message });
      }
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- learner routes: identity comes only from the AuthProvider
  async function learnerOf(req: FastifyRequest, reply: FastifyReply): Promise<string | null> {
    if (!opts.learnerAuth) {
      reply.code(503).send({ error: "learner sign-in is not configured" });
      return null;
    }
    const id = await opts.learnerAuth.authenticate(req);
    if (!id || !LEARNER_ID.test(id)) {
      reply.code(401).send({ error: "sign in required" });
      return null;
    }
    return id;
  }

  app.post("/api/learner/withdraw", async (req, reply) => {
    const id = await learnerOf(req, reply);
    if (!id) return;
    const body = req.body as { confirm?: unknown } | null;
    if (!body || body.confirm !== true) return reply.code(400).send({ error: "confirmation required" });
    const r = await withdrawSelf(pool, courseId, id);
    if (!r) return reply.code(404).send({ error: "not found" });
    return { ok: true, alreadyWithdrawn: r.alreadyWithdrawn };
  });

  app.get("/api/learner/me", async (req, reply) => {
    const id = await learnerOf(req, reply);
    if (!id) return;
    const data = (await loadRows(pool, courseId, [id])).get(id);
    if (!data) return reply.code(404).send({ error: "not found" });
    const c = await course();
    const cert = (await pool.query("SELECT certificate_id, version, status, score_hundredths FROM certificates WHERE learner_id=$1 AND course_id=$2 ORDER BY (status='active') DESC, issued_at DESC LIMIT 1", [id, courseId])).rows[0];
    return {
      learner_id: id,
      name: data.learner.name,
      status: data.learner.status,
      progress_percent: progressPercent(c, data.learner.enrolled_version, data.rows),
      certificate: cert ? { certificate_id: cert.certificate_id, version: cert.version, status: cert.status, score: fmtScore(cert.score_hundredths) } : null,
    };
  });

  return app;
}
