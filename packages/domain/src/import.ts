import type { CourseDefinition, RawRow } from "./types";
import { earliestEnrolledVersion } from "./enrollment";
import { parseScore, validateRow } from "./validation";
import { parseTimestamp } from "./time";

// F-08 / F-05: decide what an import file would do, without touching any storage.
// Pure: the caller loads ExistingState, applies the plan inside one transaction, and writes the audit.
// Rules: DEC-005 (key learner + course + module, latest completed_at wins), DEC-007 (validate, keep
// previous valid values, audit), DEC-011/D11 (an import never reactivates a withdrawn learner),
// DEC-017 (a bad pct_complete is a warning, module membership uses the resolved version).

export type LearnerStatus = "active" | "withdrawn";

export interface ExistingLearner {
  learner_id: string;
  name: string;
  timezone: string;
  enrolled_version: string;
  status: LearnerStatus;
}
export interface ExistingRecord {
  learner_id: string;
  module_id: string;
  completed_at_ms: number;
  score_hundredths: number | null;
}
export interface ExistingState {
  learners: ExistingLearner[];
  records: ExistingRecord[];
}

export interface RecordChange {
  type: "add" | "update";
  learner_id: string;
  module_id: string;
  completed_at_ms: number;
  score_hundredths: number | null;
}

export type OutcomeKind = "added" | "updated" | "unchanged" | "skipped" | "failed" | "held";
export interface RowOutcome {
  index: number;
  outcome: OutcomeKind;
  reasons: string[];
  warnings: string[];
}

export interface AuditEntry {
  type: "add" | "update" | "reject" | "skip" | "hold" | "warning" | "learner";
  learner_id: string;
  module_id?: string;
  old?: unknown;
  new?: unknown;
  reason?: string;
}

export interface ImportPlan {
  summary: Record<OutcomeKind, number>;
  changes: RecordChange[];
  learners: ExistingLearner[];
  outcomes: RowOutcome[];
  audit: AuditEntry[];
}

export function planImport(course: CourseDefinition, existing: ExistingState, rows: RawRow[]): ImportPlan {
  const outcomes: RowOutcome[] = rows.map((_, index) => ({ index, outcome: "skipped", reasons: [], warnings: [] }));
  const changes: RecordChange[] = [];
  const learners: ExistingLearner[] = [];
  const audit: AuditEntry[] = [];

  const knownLearners = new Map(existing.learners.map((l) => [l.learner_id, l]));
  const knownRecords = new Map(existing.records.map((r) => [`${r.learner_id}|${r.module_id}`, r]));

  const byLearner = new Map<string, number[]>();
  rows.forEach((r, i) => {
    const list = byLearner.get(r.learner_id);
    if (list) list.push(i);
    else byLearner.set(r.learner_id, [i]);
  });

  const set = (i: number, outcome: OutcomeKind, reasons: string[] = []) => {
    outcomes[i].outcome = outcome;
    outcomes[i].reasons = reasons;
  };

  for (const [learnerId, idxs] of byLearner) {
    const mine = idxs.map((i) => rows[i]);
    const known = knownLearners.get(learnerId);
    const version = known?.enrolled_version ?? earliestEnrolledVersion(mine);

    if (version === null) {
      for (const i of idxs) {
        set(i, "held", ["version unresolved"]);
        audit.push({ type: "hold", learner_id: learnerId, reason: "version unresolved" });
      }
      continue;
    }

    // 1. validate each row against the learner's real version
    const valid: number[] = [];
    for (const i of idxs) {
      const v = validateRow(course, rows[i], version);
      outcomes[i].warnings = v.warnings;
      for (const w of v.warnings) audit.push({ type: "warning", learner_id: learnerId, module_id: rows[i].module_id, reason: w });
      if (v.status === "rejected") {
        set(i, "failed", v.reasons);
        audit.push({ type: "reject", learner_id: learnerId, module_id: rows[i].module_id, reason: v.reasons.join("; ") });
      } else if (v.status === "excluded") {
        set(i, "skipped", v.reasons);
        audit.push({ type: "skip", learner_id: learnerId, module_id: rows[i].module_id, reason: v.reasons.join("; ") });
      } else valid.push(i);
    }

    // 2. a withdrawn learner is never reactivated by an import (D11)
    const stillValid: number[] = [];
    for (const i of valid) {
      if (known?.status === "withdrawn" && rows[i].enrollment_status === "active") {
        set(i, "failed", ["cannot reactivate a withdrawn learner"]);
        audit.push({ type: "reject", learner_id: learnerId, module_id: rows[i].module_id, reason: "cannot reactivate a withdrawn learner" });
      } else stillValid.push(i);
    }

    // 3. one winner per module inside the file: latest completed_at, ties go to the later line
    const winners = new Map<string, number>();
    for (const i of stillValid) {
      const t = parseTimestamp(rows[i].completed_at, rows[i].timezone)!;
      const cur = winners.get(rows[i].module_id);
      if (cur === undefined || t >= parseTimestamp(rows[cur].completed_at, rows[cur].timezone)!) winners.set(rows[i].module_id, i);
    }
    for (const i of stillValid) {
      if (winners.get(rows[i].module_id) !== i) {
        set(i, "skipped", ["superseded by a later row in the file"]);
        audit.push({ type: "skip", learner_id: learnerId, module_id: rows[i].module_id, reason: "superseded by a later row in the file" });
      }
    }

    // 4. learner record: create, mark withdrawn, or keep the stored name
    const accepted = [...winners.values()];
    if (accepted.length > 0 || stillValid.length > 0) {
      const sawWithdrawn = stillValid.some((i) => rows[i].enrollment_status === "withdrawn");
      const first = rows[stillValid[0]];
      if (!known) {
        const created: ExistingLearner = {
          learner_id: learnerId,
          name: first.learner_name,
          timezone: first.timezone,
          enrolled_version: version,
          status: sawWithdrawn ? "withdrawn" : "active",
        };
        learners.push(created);
        audit.push({ type: "learner", learner_id: learnerId, new: created, reason: "learner added" });
      } else {
        if (known.status === "active" && sawWithdrawn) {
          learners.push({ ...known, status: "withdrawn" });
          audit.push({ type: "learner", learner_id: learnerId, old: { status: "active" }, new: { status: "withdrawn" }, reason: "status changed to withdrawn" });
        }
        if (first.learner_name !== known.name) {
          audit.push({ type: "learner", learner_id: learnerId, old: { name: known.name }, new: { name: first.learner_name }, reason: "name differs, kept existing" });
        }
      }
    }

    // 5. record changes against what is stored
    for (const i of accepted) {
      const r = rows[i];
      const t = parseTimestamp(r.completed_at, r.timezone)!;
      const incomingScore = r.assessment_score.trim() === "" ? null : (parseScore(r.assessment_score) as { hundredths: number }).hundredths;
      const stored = knownRecords.get(`${learnerId}|${r.module_id}`);

      if (!stored) {
        changes.push({ type: "add", learner_id: learnerId, module_id: r.module_id, completed_at_ms: t, score_hundredths: incomingScore });
        set(i, "added");
        audit.push({ type: "add", learner_id: learnerId, module_id: r.module_id, new: { completed_at_ms: t, score_hundredths: incomingScore } });
        continue;
      }
      if (t < stored.completed_at_ms) {
        set(i, "skipped", ["older than stored record"]);
        audit.push({ type: "skip", learner_id: learnerId, module_id: r.module_id, reason: "older than stored record" });
        continue;
      }
      const score = incomingScore ?? stored.score_hundredths; // blank never overwrites a stored score
      if (t === stored.completed_at_ms && score === stored.score_hundredths) {
        set(i, "unchanged");
        continue;
      }
      changes.push({ type: "update", learner_id: learnerId, module_id: r.module_id, completed_at_ms: t, score_hundredths: score });
      set(i, "updated");
      audit.push({
        type: "update",
        learner_id: learnerId,
        module_id: r.module_id,
        old: { completed_at_ms: stored.completed_at_ms, score_hundredths: stored.score_hundredths },
        new: { completed_at_ms: t, score_hundredths: score },
      });
    }
  }

  const summary: Record<OutcomeKind, number> = { added: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0, held: 0 };
  for (const o of outcomes) summary[o.outcome]++;
  return { summary, changes, learners, outcomes, audit };
}
