// Types for the pure domain package. No I/O here.

/** One row of progress_export.csv, every field as the raw string from the file. */
export interface RawRow {
  learner_id: string;
  learner_name: string;
  timezone: string;
  enrolled_version: string;
  module_id: string;
  completed_at: string;
  assessment_score: string;
  pct_complete: string;
  enrollment_status: string;
}

export interface CourseModule {
  id: string;
  mandatory: boolean;
  /** D1: data flag. The final assessment is read from here, never hard-coded. */
  is_assessment?: boolean;
}

export interface CourseDefinition {
  course_id: string;
  title: string;
  current_version: number;
  versions: Record<string, { modules: CourseModule[] }>;
}

export type RowStatus = "ok" | "rejected" | "excluded";

export interface RowValidation {
  status: RowStatus;
  /** Why a row was rejected or excluded. Empty when ok. */
  reasons: string[];
  /** Problems that do not stop the row: the value is dropped, the row is kept. */
  warnings: string[];
}

export type IneligibleReason =
  | "withdrawn"
  | "version unresolved"
  | "mandatory module incomplete"
  | "score missing"
  | "score invalid"
  | "below pass mark";

export interface EligibilityResult {
  eligible: boolean;
  reason?: IneligibleReason;
  version: string | null;
  /** Score in whole hundredths (0.70 = 70), when one was found and valid. */
  scoreHundredths?: number;
  /** D4: when eligible, the UTC instant of the last required step (latest mandatory module). */
  completedAtMs?: number;
}

export interface Progress {
  percent: number;
  completedMandatory: number;
  totalMandatory: number;
}

export type CertificateStatus = "active" | "revoked";

/** One issued certificate. The id stays the same across corrections; `version` goes up (Q4c, D8). */
export interface Certificate {
  certificate_id: string;
  learner_id: string;
  course_id: string;
  version: number;
  learner_name: string;
  timezone: string;
  issued_at_ms: number;
  score_hundredths: number;
  status: CertificateStatus;
  revoked_reason?: string;
}
