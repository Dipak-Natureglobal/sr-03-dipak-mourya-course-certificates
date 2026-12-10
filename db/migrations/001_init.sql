-- SR-03 schema. Rules are enforced here as well as in @sr03/domain (DEC-007: validate at the database boundary).
-- Courses are data (client: add courses later without a rebuild). Learner emails are NOT stored here (DEC-011/012).

CREATE TABLE courses (
  course_id       text PRIMARY KEY,
  title           text NOT NULL CHECK (btrim(title) <> ''),
  current_version integer NOT NULL CHECK (current_version >= 1)
);

CREATE TABLE course_modules (
  course_id     text    NOT NULL REFERENCES courses(course_id),
  version       integer NOT NULL CHECK (version >= 1),
  module_id     text    NOT NULL CHECK (btrim(module_id) <> ''),
  position      integer NOT NULL CHECK (position >= 0),
  mandatory     boolean NOT NULL,
  is_assessment boolean NOT NULL DEFAULT false,
  PRIMARY KEY (course_id, version, module_id),
  CONSTRAINT assessment_is_mandatory CHECK (NOT is_assessment OR mandatory)
);
-- D1: at most one flagged assessment per course version.
CREATE UNIQUE INDEX one_assessment_per_version ON course_modules (course_id, version) WHERE is_assessment;

CREATE TABLE learners (
  learner_id text PRIMARY KEY CONSTRAINT learner_id_format CHECK (learner_id ~ '^L-[0-9]{3}$'),
  name       text NOT NULL CHECK (btrim(name) <> ''),
  timezone   text NOT NULL CHECK (btrim(timezone) <> ''),
  status     text NOT NULL CHECK (status IN ('active', 'withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Withdrawal is permanent (Req 3, D11). Only an admin path may undo it, and only by setting
-- app.allow_reactivation = 'on' with SET LOCAL inside its own transaction, with an audit reason.
CREATE FUNCTION learners_no_reactivation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'withdrawn' AND NEW.status = 'active'
     AND COALESCE(current_setting('app.allow_reactivation', true), '') <> 'on' THEN
    RAISE EXCEPTION 'a withdrawn learner cannot be reactivated (learner %)', OLD.learner_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER learners_no_reactivation BEFORE UPDATE ON learners FOR EACH ROW EXECUTE FUNCTION learners_no_reactivation();

CREATE TABLE enrollments (
  learner_id       text    NOT NULL REFERENCES learners(learner_id),
  course_id        text    NOT NULL REFERENCES courses(course_id),
  enrolled_version integer NOT NULL CHECK (enrolled_version >= 1),
  PRIMARY KEY (learner_id, course_id)
);

-- DEC-005 key: learner + course + module. Score is whole hundredths (D6). The export's pct_complete is not stored (Q9).
CREATE TABLE module_progress (
  learner_id       text        NOT NULL,
  course_id        text        NOT NULL,
  module_id        text        NOT NULL,
  completed_at     timestamptz NOT NULL,
  score_hundredths smallint    CHECK (score_hundredths BETWEEN 0 AND 100),
  PRIMARY KEY (learner_id, course_id, module_id),
  FOREIGN KEY (learner_id, course_id) REFERENCES enrollments(learner_id, course_id)
);

CREATE TABLE certificates (
  certificate_id   text PRIMARY KEY CONSTRAINT certificate_id_format CHECK (certificate_id ~ '^CERT-[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$'),
  learner_id       text        NOT NULL REFERENCES learners(learner_id),
  course_id        text        NOT NULL REFERENCES courses(course_id),
  version          integer     NOT NULL CHECK (version >= 1),
  learner_name     text        NOT NULL CHECK (btrim(learner_name) <> ''),
  timezone         text        NOT NULL,
  issued_at        timestamptz NOT NULL,
  score_hundredths smallint    NOT NULL CHECK (score_hundredths BETWEEN 0 AND 100),
  status           text        NOT NULL CHECK (status IN ('active', 'revoked')),
  revoked_reason   text,
  revoked_at       timestamptz,
  CONSTRAINT revoked_has_reason CHECK ((status = 'revoked') = (revoked_reason IS NOT NULL AND btrim(revoked_reason) <> ''))
);
-- D4/D8: at most one ACTIVE certificate per learner and course. This is what stops a double issue under concurrency.
CREATE UNIQUE INDEX one_active_certificate ON certificates (learner_id, course_id) WHERE status = 'active';

CREATE TABLE import_runs (
  id         bigserial PRIMARY KEY,
  actor      text        NOT NULL CHECK (btrim(actor) <> ''),
  filename   text,
  at         timestamptz NOT NULL DEFAULT now(),
  summary    jsonb       NOT NULL,
  malformed  jsonb       NOT NULL DEFAULT '[]'::jsonb
);

-- Append-only (DEC-007, T-21). No admin path may edit or delete history.
CREATE TABLE audit_log (
  id            bigserial PRIMARY KEY,
  at            timestamptz NOT NULL DEFAULT now(),
  actor         text   NOT NULL CHECK (btrim(actor) <> ''),
  action        text   NOT NULL CHECK (btrim(action) <> ''),
  learner_id    text,
  module_id     text,
  old           jsonb,
  new           jsonb,
  reason        text,
  import_run_id bigint REFERENCES import_runs(id)
);
CREATE FUNCTION audit_log_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only';
END $$;
CREATE TRIGGER audit_log_no_update BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_log_append_only();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log FOR EACH STATEMENT EXECUTE FUNCTION audit_log_append_only();
