import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type pg from "pg";

const DEFAULT_COST = 32768;
const KEY_LEN = 64;

function derive(password: string, salt: Buffer, cost: number): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password, salt, KEY_LEN, { N: cost, r: 8, p: 1, maxmem: 256 * cost * 8 + 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

/** Format: scrypt$<cost>$<salt b64>$<hash b64>. The cost is stored so it can be raised later. */
export async function hashPassword(password: string, cost = DEFAULT_COST): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, cost);
  return `scrypt$${cost}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, costStr, saltB64, keyB64] = stored.split("$");
  const cost = Number(costStr);
  if (scheme !== "scrypt" || !Number.isInteger(cost) || cost < 2 || !saltB64 || !keyB64) return false;
  const want = Buffer.from(keyB64, "base64");
  const got = await derive(password, Buffer.from(saltB64, "base64"), cost);
  return want.length === got.length && timingSafeEqual(want, got);
}

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 200;
export const EMAIL_MAX = 254;

export async function createAdmin(pool: pg.Pool, email: string, password: string, opts: { scryptCost?: number } = {}): Promise<void> {
  const e = email.trim().toLowerCase();
  if (e.length > EMAIL_MAX || !/^[^\s@]+@[^\s@]+$/.test(e)) throw new Error("invalid email");
  if (typeof password !== "string" || password.length < PASSWORD_MIN) throw new Error(`password must be at least ${PASSWORD_MIN} characters`);
  if (password.length > PASSWORD_MAX) throw new Error("password too long");
  await pool.query("INSERT INTO admins(email, password_hash) VALUES ($1, $2)", [e, await hashPassword(password, opts.scryptCost)]);
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export interface Reservation {
  t: number;
  settled: boolean;
}

/**
 * In-memory sliding window, keyed by string. One process only (see DEC-023); swap for a shared store if scaled out.
 * An attempt is reserved (record) before any await. A failure settles it; a success releases its own reservation and
 * clears only SETTLED failures, so other requests still in flight are never wiped.
 */
export class SlidingWindow {
  private hits = new Map<string, Reservation[]>();
  constructor(private max: number, private windowMs: number, private now: () => number) {}

  private live(key: string): Reservation[] {
    const t = this.now();
    const list = (this.hits.get(key) ?? []).filter((x) => x.t > t - this.windowMs);
    if (list.length) this.hits.set(key, list);
    else this.hits.delete(key);
    return list;
  }
  /** Seconds to wait when the key is already at its limit, else 0. */
  retryAfter(key: string): number {
    const list = this.live(key);
    if (list.length < this.max) return 0;
    return Math.max(1, Math.ceil((list[0].t + this.windowMs - this.now()) / 1000));
  }
  record(key: string): Reservation {
    const list = this.live(key);
    const r = { t: this.now(), settled: false };
    list.push(r);
    this.hits.set(key, list);
    if (this.hits.size > 10_000) for (const k of [...this.hits.keys()]) this.live(k);
    return r;
  }
  /** Mark a reservation as a finished failure: it now counts until the window passes or a success clears it. */
  settle(r: Reservation): void {
    r.settled = true;
  }
  release(key: string, r: Reservation): void {
    const list = this.live(key).filter((x) => x !== r);
    if (list.length) this.hits.set(key, list);
    else this.hits.delete(key);
  }
  clearSettled(key: string): void {
    const list = this.live(key).filter((x) => !x.settled);
    if (list.length) this.hits.set(key, list);
    else this.hits.delete(key);
  }
}
