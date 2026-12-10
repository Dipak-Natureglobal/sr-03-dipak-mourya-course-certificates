-- O3 / D10: an admin may record a percentage override. It is display only and never decides eligibility.
ALTER TABLE enrollments ADD COLUMN percentage_override smallint CHECK (percentage_override BETWEEN 0 AND 100);
