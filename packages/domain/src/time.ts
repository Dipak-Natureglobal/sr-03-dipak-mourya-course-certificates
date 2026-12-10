// Timestamp normalisation (DEC-004): everything becomes a UTC instant.
//  - ISO with Z              2026-11-01T10:00:00Z   read as UTC
//  - dd/mm/yyyy HH:MM        04/11/2026 09:36       day-first, wall-clock in the learner's timezone
//  - yyyy-mm-dd HH:MM[:SS]   2026-11-07 01:57:00    wall-clock in the learner's timezone (ASSUMPTION)

const ISO_Z = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?Z$/;
const SLASH = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/;
const SPACE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?$/;

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Offset of `tz` from UTC at instant `ms`, in milliseconds. */
function tzOffsetMs(ms: number, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** Wall-clock time in `tz` to a UTC epoch (ms). Two passes cover DST edges. */
function wallClockToUtc(y: number, mo: number, d: number, h: number, mi: number, s: number, tz: string): number {
  const naive = Date.UTC(y, mo - 1, d, h, mi, s);
  const first = naive - tzOffsetMs(naive, tz);
  return naive - tzOffsetMs(first, tz);
}

function validCalendar(y: number, mo: number, d: number, h: number, mi: number, s: number): boolean {
  const dt = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === mo - 1 &&
    dt.getUTCDate() === d &&
    h < 24 &&
    mi < 60 &&
    s < 60
  );
}

/** Returns epoch milliseconds (UTC) or null when the text is not a recognised timestamp. */
export function parseTimestamp(raw: string, timezone: string): number | null {
  const text = raw.trim();
  if (!text) return null;

  let m = ISO_Z.exec(text);
  if (m) {
    const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? "0"].map(Number);
    return validCalendar(y, mo, d, h, mi, s) ? Date.UTC(y, mo - 1, d, h, mi, s) : null;
  }

  if (!isValidTimezone(timezone)) return null;

  m = SLASH.exec(text);
  if (m) {
    const [d, mo, y, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map(Number);
    return validCalendar(y, mo, d, h, mi, 0) ? wallClockToUtc(y, mo, d, h, mi, 0, timezone) : null;
  }

  m = SPACE.exec(text);
  if (m) {
    const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? "0"].map(Number);
    return validCalendar(y, mo, d, h, mi, s) ? wallClockToUtc(y, mo, d, h, mi, s, timezone) : null;
  }

  return null;
}
