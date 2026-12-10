import { randomBytes } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import type { FastifyInstance } from "fastify";
import { buildApp, type LearnerAuth } from "../src/server";
import { createAdmin } from "../src/auth";
import { PM101, freshDb } from "./helpers";

const EMAIL = "admin@example.test";
const PASSWORD = "pw-" + randomBytes(12).toString("hex");
const HEADER = "learner_id,learner_name,timezone,enrolled_version,module_id,completed_at,assessment_score,pct_complete,enrollment_status";
const csv = (...lines: string[]) => [HEADER, ...lines].join("\n");
const passing = (id: string, name: string, score = "0.80", status = "active") => [
  `${id},${name},Asia/Kolkata,1,M1,2026-11-01T10:00:00Z,,100,${status}`,
  `${id},${name},Asia/Kolkata,1,M2,2026-11-03T10:00:00Z,,100,${status}`,
  `${id},${name},Asia/Kolkata,1,M3,2026-11-05T10:00:00Z,${score},100,${status}`,
];

let pool: pg.Pool;
let app: FastifyInstance;
let clock = Date.parse("2026-12-10T10:00:00Z");
const fakeLearner: LearnerAuth = { authenticate: async (req) => (req.headers["x-test-learner"] as string | undefined) ?? null };

async function start(opts: Record<string, unknown> = {}) {
  await app?.close();
  await pool?.end();
  pool = await freshDb();
  clock = Date.parse("2026-12-10T10:00:00Z");
  await createAdmin(pool, EMAIL, PASSWORD, { scryptCost: 1024 });
  app = await buildApp({ pool, courseId: "PM-101", now: () => clock, learnerAuth: fakeLearner, secureCookies: true, scryptCost: 1024, loginLimit: { max: 5, windowMs: 15 * 60_000 }, verifyLimit: { max: 1000, windowMs: 60_000 }, ...opts });
}
beforeEach(() => start());
afterAll(async () => {
  await app?.close();
  await pool?.end();
});

async function login(email = EMAIL, password = PASSWORD) {
  const r = await app.inject({ method: "POST", url: "/api/admin/login", payload: { email, password } });
  const cookie = (r.headers["set-cookie"] as string | undefined)?.split(";")[0];
  return { r, cookie: cookie ?? "" };
}
const adminReq = async (method: "GET" | "POST" | "PATCH", url: string, payload?: unknown, headers: Record<string, string> = {}) => {
  const { cookie } = await login();
  return app.inject({ method, url, payload: payload as never, headers: { cookie, ...headers } });
};
const importCsv = (text: string, cookie: string) => app.inject({ method: "POST", url: "/api/admin/import", payload: text, headers: { cookie, "content-type": "text/csv" } });
const withCookie = async () => (await login()).cookie;

describe("T-16 admin login, session and logout", () => {
  it("good credentials set an HttpOnly, SameSite=Strict, Secure session cookie and never echo the password", async () => {
    const { r } = await login();
    expect(r.statusCode).toBe(200);
    const c = String(r.headers["set-cookie"]);
    expect(c).toMatch(/HttpOnly/i);
    expect(c).toMatch(/SameSite=Strict/i);
    expect(c).toMatch(/Secure/i);
    expect(c).toMatch(/Path=\//);
    expect(r.body).not.toContain(PASSWORD);
  });

  it("wrong password and unknown email give the same 401 body (no account probing)", async () => {
    const a = await login(EMAIL, "wrong password entirely");
    const b = await login("nobody@example.test", PASSWORD);
    expect(a.r.statusCode).toBe(401);
    expect(b.r.statusCode).toBe(401);
    expect(a.r.body).toBe(b.r.body);
  });

  it.each([[{}], [{ email: EMAIL }], [{ password: PASSWORD }], [{ email: 5, password: 5 }], [{ email: "x".repeat(400), password: PASSWORD }]])("bad login body %j is 400", async (payload) => {
    const r = await app.inject({ method: "POST", url: "/api/admin/login", payload: payload as never });
    expect(r.statusCode).toBe(400);
  });

  it("email is matched case-insensitively", async () => {
    expect((await login("ADMIN@Example.TEST")).r.statusCode).toBe(200);
  });

  it("the password is stored hashed, never in plain text", async () => {
    const { rows } = await pool.query("SELECT password_hash FROM admins");
    expect(rows[0].password_hash).not.toContain(PASSWORD);
    expect(rows[0].password_hash).toMatch(/^scrypt\$/);
  });

  it("a password shorter than 12 characters cannot be set", async () => {
    await expect(createAdmin(pool, "short@example.test", "short", { scryptCost: 1024 })).rejects.toThrow(/12/);
  });

  it("logout invalidates the session at once", async () => {
    const cookie = await withCookie();
    expect((await app.inject({ method: "GET", url: "/api/admin/learners", headers: { cookie } })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: "/api/admin/logout", headers: { cookie } })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/api/admin/learners", headers: { cookie } })).statusCode).toBe(401);
  });

  it("a session expires after 8 hours", async () => {
    const cookie = await withCookie();
    clock += 8 * 3600_000 - 1000;
    expect((await app.inject({ method: "GET", url: "/api/admin/learners", headers: { cookie } })).statusCode).toBe(200);
    clock += 2000;
    expect((await app.inject({ method: "GET", url: "/api/admin/learners", headers: { cookie } })).statusCode).toBe(401);
  });

  it("the session token is stored hashed, so a database leak does not give working cookies", async () => {
    const cookie = await withCookie();
    const token = cookie.split("=")[1];
    const { rows } = await pool.query("SELECT token_hash FROM sessions");
    expect(rows[0].token_hash).not.toBe(token);
    expect(rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("rate limiting on login", () => {
  it("after 5 failures the 6th attempt is refused with 429 and Retry-After, even with the right password", async () => {
    for (let i = 0; i < 5; i++) expect((await login(EMAIL, "wrong password entirely")).r.statusCode).toBe(401);
    const r = (await login()).r;
    expect(r.statusCode).toBe(429);
    expect(Number(r.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("the lock lifts after the window", async () => {
    for (let i = 0; i < 5; i++) await login(EMAIL, "wrong password entirely");
    clock += 15 * 60_000 + 1000;
    expect((await login()).r.statusCode).toBe(200);
  });

  it("a successful login clears the failure count", async () => {
    for (let i = 0; i < 4; i++) await login(EMAIL, "wrong password entirely");
    expect((await login()).r.statusCode).toBe(200);
    for (let i = 0; i < 4; i++) expect((await login(EMAIL, "wrong password entirely")).r.statusCode).toBe(401);
  });

  it("a parallel burst cannot exceed the limit: at most 5 wrong guesses are evaluated", async () => {
    const results = await Promise.all(
      Array.from({ length: 30 }, (_, i) => app.inject({ method: "POST", url: "/api/admin/login", payload: { email: EMAIL, password: "wrong password entirely" }, remoteAddress: `10.1.0.${i + 1}` })),
    );
    const codes = results.map((r) => r.statusCode);
    expect(codes.filter((c) => c === 401).length).toBe(5);
    expect(codes.filter((c) => c === 429).length).toBe(25);
  });

  it("a correct login in a burst still works while under the limit and leaves no stuck counter", async () => {
    const [good, ...bad] = await Promise.all([login(), login(EMAIL, "wrong password entirely"), login(EMAIL, "wrong password entirely")]);
    expect(good.r.statusCode).toBe(200);
    expect(bad.map((b) => b.r.statusCode)).toEqual([401, 401]);
    for (let i = 0; i < 3; i++) expect((await login(EMAIL, "wrong password entirely")).r.statusCode).toBe(401);
  });

  it("guessing one email from many different IPs still locks that email", async () => {
    for (let i = 0; i < 5; i++) {
      const r = await app.inject({ method: "POST", url: "/api/admin/login", payload: { email: EMAIL, password: "wrong password entirely" }, remoteAddress: `10.0.0.${i + 1}` });
      expect(r.statusCode).toBe(401);
    }
    const fresh = await app.inject({ method: "POST", url: "/api/admin/login", payload: { email: EMAIL, password: PASSWORD }, remoteAddress: "10.9.9.9" });
    expect(fresh.statusCode).toBe(429);
  });

  it("failures against one email do not lock another account", async () => {
    await createAdmin(pool, "second@example.test", PASSWORD, { scryptCost: 1024 });
    for (let i = 0; i < 5; i++) await login(EMAIL, "wrong password entirely");
    expect((await login("second@example.test")).r.statusCode).toBe(200);
  });
});

describe("T-15 access control: the server refuses, not just the UI", () => {
  const routes: Array<["GET" | "POST" | "PATCH", string]> = [
    ["GET", "/api/admin/learners"],
    ["GET", "/api/admin/learners/L-001"],
    ["PATCH", "/api/admin/learners/L-001"],
    ["POST", "/api/admin/import"],
    ["POST", "/api/admin/certificates/L-001/revoke"],
  ];
  it.each(routes)("%s %s without a session is 401", async (method, url) => {
    expect((await app.inject({ method, url, payload: {} as never })).statusCode).toBe(401);
  });

  it("a made-up or malformed cookie is 401", async () => {
    for (const cookie of ["sr03_session=garbage", "sr03_session=", "sr03_session=" + "a".repeat(5000)]) {
      expect((await app.inject({ method: "GET", url: "/api/admin/learners", headers: { cookie } })).statusCode).toBe(401);
    }
  });

  it("a learner sign-in header does not open admin routes", async () => {
    expect((await app.inject({ method: "GET", url: "/api/admin/learners", headers: { "x-test-learner": "L-001" } })).statusCode).toBe(401);
  });

  it("there is no way to update or delete the audit log over HTTP", async () => {
    const cookie = await withCookie();
    for (const method of ["PUT", "PATCH", "DELETE"] as const) {
      expect([404, 405]).toContain((await app.inject({ method, url: "/api/admin/audit", headers: { cookie } })).statusCode);
    }
  });

  it("admin responses are not cacheable and carry basic security headers", async () => {
    const r = await adminReq("GET", "/api/admin/learners");
    expect(r.headers["cache-control"]).toMatch(/no-store/);
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
  });
});

describe("T-17 import over HTTP, with certificates issued automatically", () => {
  it("imports, reports a summary and issues a certificate for the passing learner only", async () => {
    const cookie = await withCookie();
    const r = await importCsv(csv(...passing("L-001", "Ana Rao"), ...passing("L-002", "Raj Das", "0.40")), cookie);
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body.import).toMatchObject({ added: 6, failed: 0 });
    expect(body.certificates).toMatchObject({ issued: 1 });
    expect((await pool.query("SELECT learner_id FROM certificates")).rows).toEqual([{ learner_id: "L-001" }]);
    expect((await pool.query("SELECT count(*)::int AS n FROM audit_log WHERE action='certificate_issue'")).rows[0].n).toBe(1);
  });

  it("importing the same file again changes nothing and issues nothing", async () => {
    const cookie = await withCookie();
    const text = csv(...passing("L-001", "Ana Rao"));
    await importCsv(text, cookie);
    const r = (await importCsv(text, cookie)).json();
    expect(r.import).toMatchObject({ added: 0, updated: 0, unchanged: 3 });
    expect(r.certificates).toMatchObject({ issued: 0 });
    expect((await pool.query("SELECT count(*)::int AS n FROM certificates")).rows[0].n).toBe(1);
  });

  it("a wrong header or an empty file is 400 and writes nothing", async () => {
    const cookie = await withCookie();
    expect((await importCsv("a,b,c\n1,2,3", cookie)).statusCode).toBe(400);
    expect((await importCsv("", cookie)).statusCode).toBe(400);
    expect((await pool.query("SELECT count(*)::int AS n FROM import_runs")).rows[0].n).toBe(0);
  });

  it("malformed lines are listed in the response and the good lines are still imported", async () => {
    const cookie = await withCookie();
    const r = (await importCsv(csv(...passing("L-001", "Ana Rao"), "L-009,only,three"), cookie)).json();
    expect(r.malformed).toEqual([{ line: 5, reason: "wrong field count" }]);
    expect(r.import.added).toBe(3);
  });

  it("an import cannot reactivate a withdrawn learner, even over HTTP", async () => {
    const cookie = await withCookie();
    await importCsv(csv(...passing("L-001", "Ana Rao", "0.80", "withdrawn")), cookie);
    const r = (await importCsv(csv("L-001,Ana Rao,Asia/Kolkata,1,M2,2026-11-09T10:00:00Z,,100,active"), cookie)).json();
    expect(r.import.failed).toBe(1);
    expect((await pool.query("SELECT status FROM learners")).rows[0].status).toBe("withdrawn");
  });

  it("a withdrawn learner in the file never gets a certificate", async () => {
    const cookie = await withCookie();
    const r = (await importCsv(csv(...passing("L-001", "Ana Rao", "0.95", "withdrawn")), cookie)).json();
    expect(r.certificates.issued).toBe(0);
  });

  it("the audit log records the admin's email from the session as the actor", async () => {
    const cookie = await withCookie();
    await importCsv(csv(...passing("L-001", "Ana Rao")), cookie);
    const actors = (await pool.query("SELECT DISTINCT actor FROM audit_log")).rows.map((x) => x.actor);
    expect(actors).toEqual([EMAIL]);
  });

  it("a body that is too large is refused", async () => {
    const cookie = await withCookie();
    const big = csv(...Array.from({ length: 80000 }, (_, i) => `L-001,Name,Asia/Kolkata,1,M1,2026-11-01T10:00:00Z,,100,active ${i}`));
    expect((await importCsv(big, cookie)).statusCode).toBe(413);
  });
});

describe("T-24 admin search, paging and load-more agree", () => {
  beforeEach(async () => {
    const cookie = await withCookie();
    const lines = Array.from({ length: 30 }, (_, i) => {
      const id = `L-${String(i + 1).padStart(3, "0")}`;
      return passing(id, i % 3 === 0 ? `Anita ${i}` : `Ravi ${i}`).slice(0, 1)[0];
    });
    await importCsv(csv(...lines, "L-031,100% Real_Name,Asia/Kolkata,1,M1,2026-11-01T10:00:00Z,,100,active"), cookie);
  });

  it("pages are in a stable order with a correct total", async () => {
    const r = (await adminReq("GET", "/api/admin/learners?page=1&pageSize=10")).json();
    expect(r.total).toBe(31);
    expect(r.items.map((x: { learner_id: string }) => x.learner_id)).toEqual(Array.from({ length: 10 }, (_, i) => `L-${String(i + 1).padStart(3, "0")}`));
    expect(r.page).toBe(1);
    expect(r.pageSize).toBe(10);
    expect(r.hasMore).toBe(true);
  });

  it("walking every page ('load more') gives each learner exactly once", async () => {
    const seen: string[] = [];
    for (let page = 1; page <= 4; page++) {
      const r = (await adminReq("GET", `/api/admin/learners?page=${page}&pageSize=10`)).json();
      seen.push(...r.items.map((x: { learner_id: string }) => x.learner_id));
      expect(r.hasMore).toBe(page < 4);
    }
    expect(seen).toHaveLength(31);
    expect(new Set(seen).size).toBe(31);
  });

  it("search is case-insensitive over name and learner id, and total matches the filter", async () => {
    const byName = (await adminReq("GET", "/api/admin/learners?q=anita")).json();
    expect(byName.total).toBe(10);
    expect(byName.items.every((x: { name: string }) => /anita/i.test(x.name))).toBe(true);
    const byId = (await adminReq("GET", "/api/admin/learners?q=l-007")).json();
    expect(byId.items.map((x: { learner_id: string }) => x.learner_id)).toEqual(["L-007"]);
  });

  it("search and paging work together: the pages of a search add up to its total, no duplicates", async () => {
    const a = (await adminReq("GET", "/api/admin/learners?q=ravi&page=1&pageSize=8")).json();
    const b = (await adminReq("GET", "/api/admin/learners?q=ravi&page=2&pageSize=8")).json();
    const c = (await adminReq("GET", "/api/admin/learners?q=ravi&page=3&pageSize=8")).json();
    expect(a.total).toBe(20);
    const ids = [...a.items, ...b.items, ...c.items].map((x: { learner_id: string }) => x.learner_id);
    expect(ids).toHaveLength(20);
    expect(new Set(ids).size).toBe(20);
    expect(c.hasMore).toBe(false);
  });

  it("LIKE wildcards in the search are literal: % and _ do not match everything", async () => {
    expect((await adminReq("GET", "/api/admin/learners?q=%25")).json().total).toBe(1); // only "100% Real_Name"
    expect((await adminReq("GET", "/api/admin/learners?q=_")).json().total).toBe(1);
    expect((await adminReq("GET", "/api/admin/learners?q=%25%25")).json().total).toBe(0);
  });

  it("a SQL-looking search is just text", async () => {
    const r = await adminReq("GET", "/api/admin/learners?q=" + encodeURIComponent("'; DROP TABLE learners; --"));
    expect(r.statusCode).toBe(200);
    expect(r.json().total).toBe(0);
    expect((await pool.query("SELECT count(*)::int AS n FROM learners")).rows[0].n).toBe(31);
  });

  it("a page past the end is empty with the same total; no results is a normal empty page", async () => {
    const past = (await adminReq("GET", "/api/admin/learners?page=99&pageSize=10")).json();
    expect(past.items).toEqual([]);
    expect(past.total).toBe(31);
    expect(past.hasMore).toBe(false);
    expect((await adminReq("GET", "/api/admin/learners?q=zzzzzz")).json()).toMatchObject({ items: [], total: 0, hasMore: false });
  });

  it.each(["page=0", "page=-1", "page=1.5", "page=abc", "pageSize=0", "pageSize=101", "pageSize=x", "q=" + "x".repeat(101)])("bad paging value %s is 400", async (qs) => {
    expect((await adminReq("GET", "/api/admin/learners?" + qs)).statusCode).toBe(400);
  });

  it("rows show progress, certificate state and status but never an email", async () => {
    const r = await adminReq("GET", "/api/admin/learners?q=L-001");
    const item = r.json().items[0];
    expect(item).toMatchObject({ learner_id: "L-001", status: "active", enrolled_version: "1", progress_percent: 33 });
    expect(JSON.stringify(item)).not.toMatch(/@/);
  });
});

describe("T-19 admin edit over HTTP", () => {
  beforeEach(async () => {
    const cookie = await withCookie();
    await importCsv(csv(...passing("L-001", "Ana Rao")), cookie);
  });

  it("edits the name, reissues the certificate with the same id, and audits with the session's email", async () => {
    const before = (await pool.query("SELECT certificate_id FROM certificates")).rows[0].certificate_id;
    const r = await adminReq("PATCH", "/api/admin/learners/L-001", { name: "Ana R. Rao", reason: "legal name" });
    expect(r.statusCode).toBe(200);
    const c = (await pool.query("SELECT certificate_id, version, learner_name FROM certificates")).rows[0];
    expect(c).toEqual({ certificate_id: before, version: 2, learner_name: "Ana R. Rao" });
    const a = (await pool.query("SELECT actor, reason FROM audit_log WHERE action='edit_name'")).rows[0];
    expect(a).toEqual({ actor: EMAIL, reason: "legal name" });
  });

  it("an actor sent in the body is ignored; the session decides who did it", async () => {
    await adminReq("PATCH", "/api/admin/learners/L-001", { name: "Ana R. Rao", reason: "r", actor: "someone-else", role: "admin" });
    expect((await pool.query("SELECT actor FROM audit_log WHERE action='edit_name'")).rows[0].actor).toBe(EMAIL);
  });

  it("a missing reason or an invalid value is 400 with the reasons listed, and nothing changes", async () => {
    const r = await adminReq("PATCH", "/api/admin/learners/L-001", { name: "", score: "70" });
    expect(r.statusCode).toBe(400);
    expect(r.json().errors).toEqual(expect.arrayContaining(["reason required", "name invalid", "score invalid"]));
    expect((await pool.query("SELECT name FROM learners")).rows[0].name).toBe("Ana Rao");
  });

  it("an unknown learner is 404", async () => {
    expect((await adminReq("PATCH", "/api/admin/learners/L-999", { name: "X Y", reason: "r" })).statusCode).toBe(404);
    expect((await adminReq("GET", "/api/admin/learners/not-an-id")).statusCode).toBe(400);
  });

  it("a score edit below the pass mark revokes the certificate, and verification then fails", async () => {
    const id = (await pool.query("SELECT certificate_id FROM certificates")).rows[0].certificate_id;
    await adminReq("PATCH", "/api/admin/learners/L-001", { score: "0.69", reason: "marking error" });
    const v = await app.inject({ method: "GET", url: `/api/verify/${id}` });
    expect(v.json()).toEqual({ valid: false, status: "revoked" });
  });

  it("withdrawing through the dialog revokes, and reactivating needs the reason", async () => {
    await adminReq("PATCH", "/api/admin/learners/L-001", { status: "withdrawn", reason: "refund" });
    expect((await pool.query("SELECT status FROM certificates")).rows[0].status).toBe("revoked");
    const r = await adminReq("PATCH", "/api/admin/learners/L-001", { status: "active", reason: "refund reversed" });
    expect(r.statusCode).toBe(200);
    expect((await pool.query("SELECT status FROM learners")).rows[0].status).toBe("active");
  });

  it("the detail view returns the learner, modules, certificate and recent audit", async () => {
    const r = (await adminReq("GET", "/api/admin/learners/L-001")).json();
    expect(r.learner).toMatchObject({ learner_id: "L-001", name: "Ana Rao", status: "active" });
    expect(r.modules).toHaveLength(3);
    expect(r.certificate).toMatchObject({ status: "active", version: 1 });
  });

  it("an admin can revoke a certificate by hand, with a reason", async () => {
    expect((await adminReq("POST", "/api/admin/certificates/L-001/revoke", { reason: " " })).statusCode).toBe(400);
    const r = await adminReq("POST", "/api/admin/certificates/L-001/revoke", { reason: "issued in error" });
    expect(r.statusCode).toBe(200);
    expect((await pool.query("SELECT status, revoked_reason FROM certificates")).rows[0]).toEqual({ status: "revoked", revoked_reason: "issued in error" });
  });
});

describe("T-07 / T-08 public verification over HTTP (no login)", () => {
  it("a valid certificate shows exactly name, course and issue date", async () => {
    const cookie = await withCookie();
    await importCsv(csv(...passing("L-001", "Ana Rao")), cookie);
    const id = (await pool.query("SELECT certificate_id FROM certificates")).rows[0].certificate_id;
    const r = await app.inject({ method: "GET", url: `/api/verify/${id}` });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ valid: true, name: "Ana Rao", course: "Practical Project Management", issue_date: "2026-11-05" });
    expect(r.headers["set-cookie"]).toBeUndefined();
  });

  it("the older document after a correction says superseded", async () => {
    const cookie = await withCookie();
    await importCsv(csv(...passing("L-001", "Ana Rao")), cookie);
    const id = (await pool.query("SELECT certificate_id FROM certificates")).rows[0].certificate_id;
    await adminReq("PATCH", "/api/admin/learners/L-001", { name: "Ana R. Rao", reason: "r" });
    expect((await app.inject({ method: "GET", url: `/api/verify/${id}?v=1` })).json()).toEqual({ valid: false, status: "superseded" });
    expect((await app.inject({ method: "GET", url: `/api/verify/${id}?v=2` })).json()).toMatchObject({ valid: true, name: "Ana R. Rao" });
  });

  it.each(["CERT-ZZZZ-ZZZZ-ZZZZ-ZZZZ", "garbage", "CERT-0000", encodeURIComponent("' OR 1=1 --")])("unknown or malformed id %s gives the same not_found", async (id) => {
    const r = await app.inject({ method: "GET", url: `/api/verify/${id}` });
    expect(r.json()).toEqual({ valid: false, status: "not_found" });
  });

  it("a bad version parameter is not_found", async () => {
    expect((await app.inject({ method: "GET", url: "/api/verify/CERT-ZZZZ-ZZZZ-ZZZZ-ZZZZ?v=abc" })).json()).toEqual({ valid: false, status: "not_found" });
  });

  it("verification is rate limited per client", async () => {
    await start({ verifyLimit: { max: 3, windowMs: 60_000 } });
    for (let i = 0; i < 3; i++) expect((await app.inject({ method: "GET", url: "/api/verify/CERT-ZZZZ-ZZZZ-ZZZZ-ZZZZ" })).statusCode).toBe(200);
    const r = await app.inject({ method: "GET", url: "/api/verify/CERT-ZZZZ-ZZZZ-ZZZZ-ZZZZ" });
    expect(r.statusCode).toBe(429);
    expect(r.headers["retry-after"]).toBeDefined();
  });
});

describe("T-22 / T-23 learner withdrawal (F-11), behind learner sign-in (A9)", () => {
  beforeEach(async () => {
    const cookie = await withCookie();
    await importCsv(csv(...passing("L-001", "Ana Rao"), ...passing("L-002", "Raj Das")), cookie);
  });
  const withdraw = (who?: string, payload: unknown = { confirm: true }) => app.inject({ method: "POST", url: "/api/learner/withdraw", payload: payload as never, headers: who ? { "x-test-learner": who } : {} });

  it("without a learner sign-in it is 401, and with no provider configured it is 503", async () => {
    expect((await withdraw()).statusCode).toBe(401);
    await start({ learnerAuth: undefined });
    expect((await withdraw("L-001")).statusCode).toBe(503);
  });

  it("the confirmation flag is required: no confirm, no withdrawal", async () => {
    expect((await withdraw("L-001", {})).statusCode).toBe(400);
    expect((await withdraw("L-001", { confirm: "yes" })).statusCode).toBe(400);
    expect((await pool.query("SELECT status FROM learners WHERE learner_id='L-001'")).rows[0].status).toBe("active");
  });

  it("a confirmed withdrawal is permanent, revokes the certificate, and is audited with the learner as actor", async () => {
    const r = await withdraw("L-001");
    expect(r.statusCode).toBe(200);
    expect((await pool.query("SELECT status FROM learners WHERE learner_id='L-001'")).rows[0].status).toBe("withdrawn");
    expect((await pool.query("SELECT status, revoked_reason FROM certificates WHERE learner_id='L-001'")).rows[0]).toEqual({ status: "revoked", revoked_reason: "withdrawn" });
    const a = (await pool.query("SELECT actor FROM audit_log WHERE action='edit_status' AND learner_id='L-001'")).rows[0];
    expect(a.actor).toBe("learner:L-001");
    expect((await pool.query("SELECT status FROM certificates WHERE learner_id='L-002'")).rows[0].status).toBe("active");
  });

  it("a second request is harmless and says it was already withdrawn", async () => {
    await withdraw("L-001");
    const r = await withdraw("L-001");
    expect(r.statusCode).toBe(200);
    expect(r.json().alreadyWithdrawn).toBe(true);
    expect((await pool.query("SELECT count(*)::int AS n FROM audit_log WHERE action='edit_status' AND learner_id='L-001'")).rows[0].n).toBe(1);
  });

  it("a learner can only withdraw themselves: the identity comes from sign-in, not the body", async () => {
    await withdraw("L-001", { confirm: true, learner_id: "L-002" });
    expect((await pool.query("SELECT status FROM learners WHERE learner_id='L-002'")).rows[0].status).toBe("active");
  });

  it("a withdrawn learner cannot get back in: no learner route reactivates, and the admin route is closed to them", async () => {
    await withdraw("L-001");
    const r = await app.inject({ method: "PATCH", url: "/api/admin/learners/L-001", payload: { status: "active", reason: "please" }, headers: { "x-test-learner": "L-001" } });
    expect(r.statusCode).toBe(401);
    expect((await pool.query("SELECT status FROM learners WHERE learner_id='L-001'")).rows[0].status).toBe("withdrawn");
  });

  it("a signed-in learner who is not in the data is 404 and nothing leaks", async () => {
    expect((await withdraw("L-777")).statusCode).toBe(404);
  });

  it("learners see only their own record, with score, behind sign-in", async () => {
    const me = await app.inject({ method: "GET", url: "/api/learner/me", headers: { "x-test-learner": "L-001" } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ learner_id: "L-001", name: "Ana Rao", status: "active", certificate: { status: "active" } });
    expect(JSON.stringify(me.json())).not.toMatch(/Raj|L-002/);
    expect((await app.inject({ method: "GET", url: "/api/learner/me" })).statusCode).toBe(401);
  });

  it("there is no public lookup by learner id", async () => {
    for (const url of ["/api/learner/L-001", "/api/learners/L-001", "/api/learner?id=L-001"]) {
      expect((await app.inject({ method: "GET", url })).statusCode).toBe(404);
    }
  });
});
