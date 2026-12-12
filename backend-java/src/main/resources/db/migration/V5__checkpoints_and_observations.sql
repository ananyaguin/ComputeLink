-- Small checkpoints and measured scheduling rows. Existing task results are not changed.

CREATE TABLE task_checkpoints (
    id CHAR(32) NOT NULL,
    task_id CHAR(32) NOT NULL,
    worker_id CHAR(32) NOT NULL,
    workload VARCHAR(32) NOT NULL,
    step INT NOT NULL,
    sum_value BIGINT NOT NULL,
    state_hash CHAR(64) NOT NULL,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_checkpoints_task (task_id, created_at),
    CONSTRAINT fk_checkpoints_task FOREIGN KEY (task_id) REFERENCES tasks (id),
    CONSTRAINT fk_checkpoints_worker FOREIGN KEY (worker_id) REFERENCES workers (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE schedule_observations (
    id CHAR(32) NOT NULL,
    session_id CHAR(32) NOT NULL,
    task_id CHAR(32) NOT NULL,
    worker_id CHAR(32) NOT NULL,
    kind VARCHAR(32) NOT NULL,
    units INT NOT NULL,
    elapsed_ms DOUBLE NOT NULL,
    benchmark_ms DOUBLE NULL,
    success BOOLEAN NOT NULL,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_observations_session (session_id, created_at),
    CONSTRAINT fk_observations_session FOREIGN KEY (session_id) REFERENCES sessions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
