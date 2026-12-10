// Starts ONE disposable PostgreSQL container for the whole run and removes it afterwards (A3).
// Bound to 127.0.0.1 on a random free port. The password is a throwaway for this container only.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import pg from "pg";
import type { GlobalSetupContext } from "vitest/node";

const IMAGE = "postgres:16-alpine";
const name = `sr03-test-${randomBytes(4).toString("hex")}`;

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

async function waitUntilReady(url: string) {
  const deadline = Date.now() + 90_000;
  let streak = 0;
  while (Date.now() < deadline) {
    const c = new pg.Client({ connectionString: url, connectionTimeoutMillis: 2000 });
    try {
      await c.connect();
      await c.query("select 1");
      streak++;
    } catch {
      streak = 0;
    } finally {
      await c.end().catch(() => undefined);
    }
    // The image restarts the server once after init, so require a few good checks in a row.
    if (streak >= 3) return;
    await new Promise((r) => setTimeout(r, 700));
  }
  throw new Error("test database did not become ready in 90 s");
}

export default async function setup({ provide }: GlobalSetupContext) {
  docker("run", "-d", "--rm", "--name", name, "-p", "127.0.0.1::5432", "-e", "POSTGRES_PASSWORD=test", "-e", "POSTGRES_DB=sr03_test", IMAGE);
  try {
    const mapping = docker("port", name, "5432/tcp").split("\n")[0]; // 127.0.0.1:49153
    const port = mapping.slice(mapping.lastIndexOf(":") + 1);
    const url = `postgres://postgres:test@127.0.0.1:${port}/sr03_test`;
    await waitUntilReady(url);
    provide("dbUrl", url);
  } catch (e) {
    try { docker("rm", "-f", name); } catch { /* already gone */ }
    throw e;
  }
  return () => {
    try { docker("rm", "-f", name); } catch { /* already gone */ }
  };
}

declare module "vitest" {
  export interface ProvidedContext {
    dbUrl: string;
  }
}
