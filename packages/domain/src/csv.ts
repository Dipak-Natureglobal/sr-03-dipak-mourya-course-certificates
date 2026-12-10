import type { RawRow } from "./types";

/** The exact header of progress_export.csv. A different header rejects the whole file. */
export const CSV_HEADER = [
  "learner_id",
  "learner_name",
  "timezone",
  "enrolled_version",
  "module_id",
  "completed_at",
  "assessment_score",
  "pct_complete",
  "enrollment_status",
] as const;

export interface MalformedLine {
  line: number;
  reason: string;
}

export type CsvParse =
  | { ok: true; rows: RawRow[]; malformed: MalformedLine[] }
  | { ok: false; error: string };

interface Rec {
  line: number;
  fields: string[];
  unterminated: boolean;
}

/** Minimal RFC 4180 reader: quoted fields, "" escapes, CRLF or LF. Pure, never throws. */
function readRecords(text: string): Rec[] {
  const recs: Rec[] = [];
  let fields: string[] = [];
  let cur = "";
  let inQuotes = false;
  let line = 1;
  let startLine = 1;

  const endField = () => {
    fields.push(cur);
    cur = "";
  };
  const endRecord = (unterminated: boolean) => {
    endField();
    recs.push({ line: startLine, fields, unterminated });
    fields = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else inQuotes = false;
      } else {
        if (ch === "\n") line++;
        cur += ch;
      }
      continue;
    }
    if (ch === '"' && cur === "") inQuotes = true;
    else if (ch === ",") endField();
    else if (ch === "\r") continue;
    else if (ch === "\n") {
      endRecord(false);
      line++;
      startLine = line;
    } else cur += ch;
  }
  if (inQuotes) endRecord(true);
  else if (cur !== "" || fields.length > 0) endRecord(false);
  return recs;
}

export function parseCsv(input: string): CsvParse {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const recs = readRecords(text).filter((r) => !(r.fields.length === 1 && r.fields[0].trim() === ""));
  if (recs.length === 0) return { ok: false, error: "file is empty" };

  const header = recs[0].fields.map((f) => f.trim());
  const same = header.length === CSV_HEADER.length && CSV_HEADER.every((h, i) => header[i] === h);
  if (!same) return { ok: false, error: `header must be exactly: ${CSV_HEADER.join(",")}` };

  const rows: RawRow[] = [];
  const malformed: MalformedLine[] = [];
  for (const rec of recs.slice(1)) {
    if (rec.unterminated) malformed.push({ line: rec.line, reason: "unterminated quote" });
    else if (rec.fields.length !== CSV_HEADER.length) malformed.push({ line: rec.line, reason: "wrong field count" });
    else rows.push(Object.fromEntries(CSV_HEADER.map((h, i) => [h, rec.fields[i]])) as unknown as RawRow);
  }
  return { ok: true, rows, malformed };
}
