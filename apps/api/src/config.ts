import { randomBytes } from "node:crypto";

export interface Config {
  databaseUrl: string;
  port: number;
  courseId: string;
  secureCookies: boolean;
  /** Only true behind a reverse proxy you control; otherwise a client could fake its IP and dodge rate limits. */
  trustProxy: boolean;
}

const bool = (name: string, v: string | undefined, def: boolean): boolean => {
  if (v === undefined) return def;
  if (v === "true") return true;
  if (v === "false") return false;
  throw new Error(`${name} must be "true" or "false"`);
};

/** Settings come from the environment only. Secrets are never defaulted and never printed. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const databaseUrl = env.DATABASE_URL?.trim();
  if (!databaseUrl) throw new Error("DATABASE_URL is required");
  const portText = env.PORT ?? "3001";
  const port = Number(portText);
  if (!/^\d{1,5}$/.test(portText) || port < 1 || port > 65535) throw new Error("PORT must be a whole number from 1 to 65535");
  return {
    databaseUrl,
    port,
    courseId: env.COURSE_ID?.trim() || "PM-101",
    secureCookies: bool("COOKIE_SECURE", env.COOKIE_SECURE, true),
    trustProxy: bool("TRUST_PROXY", env.TRUST_PROXY, false),
  };
}

export const generatePassword = () => randomBytes(24).toString("base64url");
