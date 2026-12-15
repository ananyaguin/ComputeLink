-- Projects group jobs. Grants record an explicit accept and start.
-- Existing jobs stay published so current sessions remain visible.
-- A grant is still required before a worker can claim their tasks.

CREATE TABLE projects (
    id CHAR(32) NOT NULL,
    session_id CHAR(32) NOT NULL,
    name VARCHAR(80) NOT NULL,
    description VARCHAR(500) NOT NULL DEFAULT '',
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_projects_session FOREIGN KEY (session_id) REFERENCES sessions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE jobs
    ADD COLUMN project_id CHAR(32) NULL,
    ADD COLUMN category VARCHAR(40) NOT NULL DEFAULT 'mathematical',
    ADD COLUMN summary VARCHAR(500) NOT NULL DEFAULT '',
    ADD COLUMN published TINYINT(1) NOT NULL DEFAULT 1,
    ADD COLUMN paused TINYINT(1) NOT NULL DEFAULT 0,
    ADD COLUMN workload_version VARCHAR(16) NOT NULL DEFAULT '1',
    ADD COLUMN requirements_json TEXT NULL;

-- Separate statement: TiDB cannot add a column and a foreign key on it in one ALTER.
ALTER TABLE jobs
    ADD CONSTRAINT fk_jobs_project FOREIGN KEY (project_id) REFERENCES projects (id);

CREATE TABLE job_grants (
    id CHAR(32) NOT NULL,
    job_id CHAR(32) NOT NULL,
    worker_id CHAR(32) NOT NULL,
    accepted_at DATETIME(3) NOT NULL,
    started_at DATETIME(3) NULL,
    stopped_at DATETIME(3) NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_job_grants_worker UNIQUE (job_id, worker_id),
    CONSTRAINT fk_grants_job FOREIGN KEY (job_id) REFERENCES jobs (id),
    CONSTRAINT fk_grants_worker FOREIGN KEY (worker_id) REFERENCES workers (id),
    INDEX idx_job_grants_worker (worker_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
