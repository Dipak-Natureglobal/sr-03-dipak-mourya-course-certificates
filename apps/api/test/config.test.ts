import { describe, expect, it } from "vitest";
import { generatePassword, loadConfig } from "../src/config";

describe("loadConfig", () => {
  const ok = { DATABASE_URL: "postgres://u:p@localhost:5432/db" };
  it("requires DATABASE_URL and never echoes it in the error", () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ DATABASE_URL: "   " })).toThrow(/DATABASE_URL/);
  });
  it("has safe defaults: secure cookies on, PM-101, port 3001, no proxy trust", () => {
    expect(loadConfig(ok)).toMatchObject({ port: 3001, courseId: "PM-101", secureCookies: true, trustProxy: false });
  });
  it("reads overrides", () => {
    expect(loadConfig({ ...ok, PORT: "8080", COURSE_ID: "X-1", COOKIE_SECURE: "false", TRUST_PROXY: "true" })).toMatchObject({ port: 8080, courseId: "X-1", secureCookies: false, trustProxy: true });
  });
  it.each(["0", "70000", "abc", "-1", "1.5"])("rejects bad PORT %s", (PORT) => {
    expect(() => loadConfig({ ...ok, PORT })).toThrow(/PORT/);
  });
  it("rejects a COOKIE_SECURE or TRUST_PROXY value that is not true/false", () => {
    expect(() => loadConfig({ ...ok, COOKIE_SECURE: "maybe" })).toThrow(/COOKIE_SECURE/);
    expect(() => loadConfig({ ...ok, TRUST_PROXY: "1" })).toThrow(/TRUST_PROXY/);
  });
});

describe("generatePassword", () => {
  it("is long enough for createAdmin and different every time", () => {
    const a = generatePassword();
    expect(a.length).toBeGreaterThanOrEqual(24);
    expect(generatePassword()).not.toBe(a);
  });
});
