import { describe, it, expect } from "vitest";
import { parseCsv, CSV_HEADER } from "../src/csv";

const HEADER = CSV_HEADER.join(",");
const LINE = "L-001,Test Learner,Asia/Kolkata,1,M1,2026-11-01T10:00:00Z,,100,active";

describe("T-17 parseCsv", () => {
  it("parses a header and rows into RawRow objects", () => {
    const r = parseCsv(`${HEADER}\n${LINE}\n`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ learner_id: "L-001", module_id: "M1", assessment_score: "", enrollment_status: "active" });
    expect(r.malformed).toEqual([]);
  });

  it("strips a BOM and handles CRLF line endings", () => {
    const r = parseCsv(`﻿${HEADER}\r\n${LINE}\r\n`);
    expect(r.ok && r.rows.length).toBe(1);
  });

  it("handles a quoted field containing a comma and an escaped quote", () => {
    const r = parseCsv(`${HEADER}\nL-002,"Silva, Pierre ""PJ""",Asia/Dubai,3,M1,2026-11-01T10:00:00Z,,100,active\n`);
    expect(r.ok && r.rows[0].learner_name).toBe('Silva, Pierre "PJ"');
  });

  it("skips blank lines", () => {
    const r = parseCsv(`${HEADER}\n\n${LINE}\n\n`);
    expect(r.ok && r.rows.length).toBe(1);
  });

  it("reports a row with the wrong number of fields with its line number, and keeps the good rows", () => {
    const r = parseCsv(`${HEADER}\n${LINE}\nL-003,only,three\n`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.rows).toHaveLength(1);
    expect(r.malformed).toEqual([{ line: 3, reason: "wrong field count" }]);
  });

  it.each([
    ["an empty file", ""],
    ["only whitespace", "  \n \n"],
    ["a missing header", `${LINE}\n`],
    ["a header with a column missing", "learner_id,learner_name\nL-001,x\n"],
    ["a header with an extra column", `${HEADER},extra\n${LINE},x\n`],
    ["a header in the wrong order", `learner_name,learner_id,timezone,enrolled_version,module_id,completed_at,assessment_score,pct_complete,enrollment_status\n`],
  ])("rejects the whole file for %s", (_name, text) => {
    const r = parseCsv(text);
    expect(r.ok).toBe(false);
  });

  it("a header with no data rows is a valid, empty import", () => {
    const r = parseCsv(`${HEADER}\n`);
    expect(r.ok && r.rows.length).toBe(0);
  });

  it("an unterminated quote is a malformed row, not a crash", () => {
    const r = parseCsv(`${HEADER}\nL-001,"unterminated,Asia/Kolkata,1,M1,2026-11-01T10:00:00Z,,100,active\n`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.rows).toHaveLength(0);
    expect(r.malformed.length).toBe(1);
  });
});
