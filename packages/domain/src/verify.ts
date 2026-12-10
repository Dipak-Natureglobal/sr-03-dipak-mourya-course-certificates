import type { Certificate, CourseDefinition } from "./types";
import { normalizeCertificateId } from "./certificate-id";

// F-03: public certificate verification. No login. Shows only name, course and issue date, and nothing
// when a certificate is not valid (client Q8, Q10, D3). Malformed and unknown ids give the same answer,
// so the response cannot be used to probe which ids exist.

export interface VerifyDeps {
  lookup: (certificateId: string) => Certificate | undefined;
  course: (courseId: string) => CourseDefinition | undefined;
}

export type VerifyResult =
  | { valid: true; name: string; course: string; issue_date: string }
  | { valid: false; status: "not_found" | "revoked" | "superseded" };

const NOT_FOUND: VerifyResult = { valid: false, status: "not_found" };

/** The calendar date of an instant in the learner's timezone, as YYYY-MM-DD (Q10). */
export function formatLocalDate(ms: number, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * `presentedVersion` is the version printed on the document being checked. After a correction the
 * certificate keeps its id and its version goes up, so an older document verifies as superseded (Q4c, D8).
 */
export function verifyCertificate(rawId: string, deps: VerifyDeps, presentedVersion?: number): VerifyResult {
  const id = normalizeCertificateId(rawId);
  if (id === null) return NOT_FOUND;
  if (presentedVersion !== undefined && (!Number.isInteger(presentedVersion) || presentedVersion < 1)) return NOT_FOUND;

  const cert = deps.lookup(id);
  if (!cert) return NOT_FOUND;
  if (cert.status === "revoked") return { valid: false, status: "revoked" };

  const course = deps.course(cert.course_id);
  if (!course) return NOT_FOUND;

  if (presentedVersion !== undefined) {
    if (presentedVersion > cert.version) return NOT_FOUND;
    if (presentedVersion < cert.version) return { valid: false, status: "superseded" };
  }

  return {
    valid: true,
    name: cert.learner_name,
    course: course.title,
    issue_date: formatLocalDate(cert.issued_at_ms, cert.timezone),
  };
}
