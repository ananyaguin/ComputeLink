-- Work modes, owner review queue, notifications, and human drafts.
-- Task status stays the execution lifecycle. Review status is separate.

ALTER TABLE jobs
    ADD COLUMN work_mode VARCHAR(24) NOT NULL DEFAULT 'automatic';

CREATE TABLE submissions (
    id CHAR(32) NOT NULL,
    session_id CHAR(32) NOT NULL,
    job_id CHAR(32) NOT NULL,
    task_id CHAR(32) NOT NULL,
    attempt_id CHAR(32) NOT NULL,
    result_id CHAR(32) NOT NULL,
    worker_id CHAR(32) NOT NULL,
    work_mode VARCHAR(24) NOT NULL,
    review_status VARCHAR(32) NOT NULL,
    validation_valid TINYINT(1) NOT NULL,
    validation_reason VARCHAR(200) NOT NULL DEFAULT '',
    contributor_notes VARCHAR(1000) NOT NULL DEFAULT '',
    owner_notes VARCHAR(1000) NOT NULL DEFAULT '',
    revision_of CHAR(32) NULL,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    reviewed_at DATETIME(3) NULL,
    reviewed_by CHAR(32) NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_submissions_session FOREIGN KEY (session_id) REFERENCES sessions (id),
    CONSTRAINT fk_submissions_job FOREIGN KEY (job_id) REFERENCES jobs (id),
    CONSTRAINT fk_submissions_task FOREIGN KEY (task_id) REFERENCES tasks (id),
    CONSTRAINT fk_submissions_attempt FOREIGN KEY (attempt_id) REFERENCES task_attempts (id),
    CONSTRAINT fk_submissions_result FOREIGN KEY (result_id) REFERENCES task_results (id),
    CONSTRAINT fk_submissions_worker FOREIGN KEY (worker_id) REFERENCES workers (id),
    INDEX idx_submissions_session_status (session_id, review_status),
    INDEX idx_submissions_worker (worker_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE review_actions (
    id CHAR(32) NOT NULL,
    submission_id CHAR(32) NOT NULL,
    actor_user_id CHAR(32) NULL,
    action VARCHAR(24) NOT NULL,
    note VARCHAR(1000) NOT NULL DEFAULT '',
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_review_actions_submission FOREIGN KEY (submission_id) REFERENCES submissions (id),
    INDEX idx_review_actions_submission (submission_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE notifications (
    id CHAR(32) NOT NULL,
    user_id CHAR(32) NOT NULL,
    session_id CHAR(32) NULL,
    kind VARCHAR(40) NOT NULL,
    title VARCHAR(120) NOT NULL,
    body VARCHAR(500) NOT NULL,
    read_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users (id),
    INDEX idx_notifications_user_created (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE human_drafts (
    id CHAR(32) NOT NULL,
    task_id CHAR(32) NOT NULL,
    worker_id CHAR(32) NOT NULL,
    draft_text MEDIUMTEXT NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_human_drafts_task_worker UNIQUE (task_id, worker_id),
    CONSTRAINT fk_human_drafts_task FOREIGN KEY (task_id) REFERENCES tasks (id),
    CONSTRAINT fk_human_drafts_worker FOREIGN KEY (worker_id) REFERENCES workers (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
