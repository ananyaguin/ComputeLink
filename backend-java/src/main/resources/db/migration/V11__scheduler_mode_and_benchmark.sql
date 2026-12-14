-- Session-wide scheduler override and lightweight benchmark trial records.

ALTER TABLE settings
    ADD COLUMN scheduler_mode VARCHAR(16) NULL;

CREATE TABLE benchmark_trials (
    id CHAR(32) NOT NULL,
    session_id CHAR(32) NOT NULL,
    job_id CHAR(32) NULL,
    mode VARCHAR(16) NOT NULL,
    workload VARCHAR(32) NOT NULL,
    worker_count INT NOT NULL,
    task_count INT NOT NULL,
    completed_tasks INT NOT NULL,
    failed_tasks INT NOT NULL,
    straggler_events INT NOT NULL,
    wall_ms DOUBLE NULL,
    median_task_ms DOUBLE NULL,
    average_task_ms DOUBLE NULL,
    single_device_baseline_ms DOUBLE NULL,
    note VARCHAR(500) NOT NULL DEFAULT '',
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_benchmark_session (session_id, created_at),
    CONSTRAINT fk_benchmark_session FOREIGN KEY (session_id) REFERENCES sessions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
