-- Idempotent submissions: one review row per attempt and per result.
-- Distinct tasks and new attempts (including revisions) stay separate.
-- If accidental duplicate rows already exist for the same attempt, keep the earliest id.

DELETE ra FROM review_actions ra
INNER JOIN submissions s ON s.id = ra.submission_id
INNER JOIN (
    SELECT attempt_id, MIN(id) AS keep_id
    FROM submissions
    GROUP BY attempt_id
    HAVING COUNT(*) > 1
) d ON d.attempt_id = s.attempt_id AND s.id <> d.keep_id;

DELETE s FROM submissions s
INNER JOIN (
    SELECT attempt_id, MIN(id) AS keep_id
    FROM submissions
    GROUP BY attempt_id
    HAVING COUNT(*) > 1
) d ON d.attempt_id = s.attempt_id AND s.id <> d.keep_id;

DELETE ra FROM review_actions ra
INNER JOIN submissions s ON s.id = ra.submission_id
INNER JOIN (
    SELECT result_id, MIN(id) AS keep_id
    FROM submissions
    GROUP BY result_id
    HAVING COUNT(*) > 1
) d ON d.result_id = s.result_id AND s.id <> d.keep_id;

DELETE s FROM submissions s
INNER JOIN (
    SELECT result_id, MIN(id) AS keep_id
    FROM submissions
    GROUP BY result_id
    HAVING COUNT(*) > 1
) d ON d.result_id = s.result_id AND s.id <> d.keep_id;

ALTER TABLE submissions
    ADD UNIQUE KEY uk_submissions_attempt (attempt_id);

ALTER TABLE submissions
    ADD UNIQUE KEY uk_submissions_result (result_id);
