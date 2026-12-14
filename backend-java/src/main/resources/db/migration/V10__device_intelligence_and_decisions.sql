-- Additive device telemetry, checkpoint versions, and schedule decision history.

ALTER TABLE worker_telemetry
    ADD COLUMN js_heap_mb DOUBLE NULL,
    ADD COLUMN gpu_adapter VARCHAR(120) NULL,
    ADD COLUMN coordinator_rtt_ms DOUBLE NULL,
    ADD COLUMN profile_version INT NOT NULL DEFAULT 1,
    ADD COLUMN gpu_benchmark_ms DOUBLE NULL;

ALTER TABLE task_checkpoints
    ADD COLUMN checkpoint_version INT NOT NULL DEFAULT 1,
    ADD COLUMN attempt_id CHAR(32) NULL,
    ADD COLUMN previous_id CHAR(32) NULL;

CREATE TABLE schedule_decisions (
    id CHAR(32) NOT NULL,
    session_id CHAR(32) NOT NULL,
    task_id CHAR(32) NOT NULL,
    worker_id CHAR(32) NOT NULL,
    mode VARCHAR(16) NOT NULL,
    decision VARCHAR(32) NOT NULL,
    reason VARCHAR(500) NOT NULL,
    predicted_ms DOUBLE NULL,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_decisions_session (session_id, created_at),
    CONSTRAINT fk_decisions_session FOREIGN KEY (session_id) REFERENCES sessions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
