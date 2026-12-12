-- Coordinator tables adapted from the Python SQLAlchemy models.
-- Hash-chain seeds and checksums are unsigned 32-bit values.
-- tasks.result_id points at the accepted result and is not a foreign key,
-- matching the existing coordinator and avoiding a cycle with task_results.

CREATE TABLE sessions (
    id CHAR(32) NOT NULL,
    name VARCHAR(60) NOT NULL,
    description VARCHAR(160) NOT NULL DEFAULT '',
    status VARCHAR(16) NOT NULL DEFAULT 'created',
    join_token_hash CHAR(64) NOT NULL,
    join_token_expires_at DATETIME(3) NOT NULL,
    master_token_hash CHAR(64) NOT NULL,
    created_at DATETIME(3) NOT NULL,
    started_at DATETIME(3) NULL,
    stopped_at DATETIME(3) NULL,
    PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE workers (
    id CHAR(32) NOT NULL,
    session_id CHAR(32) NOT NULL,
    display_name VARCHAR(40) NOT NULL,
    paused TINYINT(1) NOT NULL DEFAULT 0,
    connected TINYINT(1) NOT NULL DEFAULT 1,
    left_at DATETIME(3) NULL,
    worker_token_hash CHAR(64) NOT NULL,
    last_seen_at DATETIME(3) NOT NULL,
    missed_heartbeats INT NOT NULL DEFAULT 0,
    joined_at DATETIME(3) NOT NULL,
    user_agent VARCHAR(300) NOT NULL DEFAULT '',
    browser VARCHAR(40) NOT NULL DEFAULT '',
    device_type VARCHAR(16) NOT NULL DEFAULT 'unknown',
    hardware_concurrency INT NULL,
    device_memory_gb DOUBLE NULL,
    benchmark_ms DOUBLE NULL,
    last_task_ms DOUBLE NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_workers_session FOREIGN KEY (session_id) REFERENCES sessions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE jobs (
    id CHAR(32) NOT NULL,
    session_id CHAR(32) NOT NULL,
    name VARCHAR(60) NOT NULL,
    kind VARCHAR(32) NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'queued',
    total_units INT NOT NULL,
    chunk_size INT NOT NULL,
    seed INT UNSIGNED NOT NULL,
    params_json TEXT NULL,
    assembled_json TEXT NULL,
    created_at DATETIME(3) NOT NULL,
    completed_at DATETIME(3) NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_jobs_session FOREIGN KEY (session_id) REFERENCES sessions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tasks (
    id CHAR(32) NOT NULL,
    job_id CHAR(32) NOT NULL,
    status VARCHAR(16) NOT NULL,
    assigned_worker_id CHAR(32) NULL,
    attempt_number INT NOT NULL DEFAULT 0,
    lease_expires_at DATETIME(3) NULL,
    lease_token VARCHAR(64) NULL,
    start_unit INT NOT NULL,
    end_unit INT NOT NULL,
    created_at DATETIME(3) NOT NULL,
    started_at DATETIME(3) NULL,
    completed_at DATETIME(3) NULL,
    result_id CHAR(32) NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_tasks_job FOREIGN KEY (job_id) REFERENCES jobs (id),
    CONSTRAINT fk_tasks_worker FOREIGN KEY (assigned_worker_id) REFERENCES workers (id),
    INDEX idx_tasks_job_status_created (job_id, status, created_at),
    INDEX idx_tasks_status_lease (status, lease_expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE task_attempts (
    id CHAR(32) NOT NULL,
    task_id CHAR(32) NOT NULL,
    worker_id CHAR(32) NOT NULL,
    attempt_number INT NOT NULL,
    lease_token VARCHAR(64) NOT NULL,
    status VARCHAR(16) NOT NULL,
    started_at DATETIME(3) NOT NULL,
    finished_at DATETIME(3) NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_attempts_task FOREIGN KEY (task_id) REFERENCES tasks (id),
    CONSTRAINT fk_attempts_worker FOREIGN KEY (worker_id) REFERENCES workers (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE task_results (
    id CHAR(32) NOT NULL,
    task_id CHAR(32) NOT NULL,
    attempt_id CHAR(32) NOT NULL,
    value INT UNSIGNED NOT NULL,
    elapsed_ms DOUBLE NOT NULL,
    valid TINYINT(1) NOT NULL,
    reason VARCHAR(200) NOT NULL DEFAULT '',
    payload MEDIUMTEXT NULL,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_results_task FOREIGN KEY (task_id) REFERENCES tasks (id),
    CONSTRAINT fk_results_attempt FOREIGN KEY (attempt_id) REFERENCES task_attempts (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE worker_telemetry (
    id INT NOT NULL AUTO_INCREMENT,
    worker_id CHAR(32) NOT NULL,
    hardware_concurrency INT NULL,
    device_memory_gb DOUBLE NULL,
    benchmark_ms DOUBLE NULL,
    last_task_ms DOUBLE NULL,
    user_agent VARCHAR(300) NOT NULL DEFAULT '',
    browser VARCHAR(40) NOT NULL DEFAULT '',
    device_type VARCHAR(16) NOT NULL DEFAULT 'unknown',
    note VARCHAR(40) NOT NULL DEFAULT '',
    recorded_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_telemetry_worker FOREIGN KEY (worker_id) REFERENCES workers (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE event_logs (
    id INT NOT NULL AUTO_INCREMENT,
    session_id CHAR(32) NOT NULL,
    level VARCHAR(16) NOT NULL DEFAULT 'info',
    kind VARCHAR(40) NOT NULL,
    message VARCHAR(300) NOT NULL,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_events_session FOREIGN KEY (session_id) REFERENCES sessions (id),
    INDEX idx_event_logs_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
