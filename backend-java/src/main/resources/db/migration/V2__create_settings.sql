-- Singleton coordinator settings. Defaults match the Python settings row.

CREATE TABLE settings (
    id INT NOT NULL,
    heartbeat_interval_s DOUBLE NOT NULL DEFAULT 4,
    heartbeat_timeout_s DOUBLE NOT NULL DEFAULT 15,
    lease_s DOUBLE NOT NULL DEFAULT 45,
    join_token_ttl_hours INT NOT NULL DEFAULT 12,
    max_chunk INT NOT NULL DEFAULT 1000000,
    max_tasks_per_job INT NOT NULL DEFAULT 200,
    benchmark_iters INT NOT NULL DEFAULT 200000,
    max_inflight INT NOT NULL DEFAULT 1,
    PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO settings (id) VALUES (1);
