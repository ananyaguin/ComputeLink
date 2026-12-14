-- Owner approval is separate from Java's result check.
-- Existing jobs stay automatic.

ALTER TABLE jobs
    ADD COLUMN work_mode VARCHAR(16) NOT NULL DEFAULT 'automatic';

CREATE TABLE submissions (
    id CHAR(32) NOT NULL,
    task_id CHAR(32) NOT NULL,
    job_id CHAR(32) NOT NULL,
    worker_id CHAR(32) NOT NULL,
    attempt_id CHAR(32) NULL,
    body MEDIUMTEXT NOT NULL,
    status VARCHAR(32) NOT NULL,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_submissions_task FOREIGN KEY (task_id) REFERENCES tasks (id),
    CONSTRAINT fk_submissions_job FOREIGN KEY (job_id) REFERENCES jobs (id),
    CONSTRAINT fk_submissions_worker FOREIGN KEY (worker_id) REFERENCES workers (id),
    INDEX idx_submissions_job_status (job_id, status),
    INDEX idx_submissions_worker (worker_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE review_events (
    id CHAR(32) NOT NULL,
    submission_id CHAR(32) NOT NULL,
    action VARCHAR(24) NOT NULL,
    note VARCHAR(500) NOT NULL DEFAULT '',
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_review_events_submission FOREIGN KEY (submission_id) REFERENCES submissions (id),
    INDEX idx_review_events_submission (submission_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE human_drafts (
    task_id CHAR(32) NOT NULL,
    worker_id CHAR(32) NOT NULL,
    body MEDIUMTEXT NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    PRIMARY KEY (task_id, worker_id),
    CONSTRAINT fk_drafts_task FOREIGN KEY (task_id) REFERENCES tasks (id),
    CONSTRAINT fk_drafts_worker FOREIGN KEY (worker_id) REFERENCES workers (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE notices (
    id INT NOT NULL AUTO_INCREMENT,
    session_id CHAR(32) NOT NULL,
    audience VARCHAR(16) NOT NULL,
    user_id CHAR(32) NULL,
    kind VARCHAR(40) NOT NULL,
    message VARCHAR(300) NOT NULL,
    created_at DATETIME(3) NOT NULL,
    read_at DATETIME(3) NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_notices_session FOREIGN KEY (session_id) REFERENCES sessions (id),
    INDEX idx_notices_audience (session_id, audience, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
