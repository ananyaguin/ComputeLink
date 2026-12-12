-- Shared account-write counter. One row per hashed client address. Existing users are not changed.

CREATE TABLE account_attempt_windows (
    client_key CHAR(64) NOT NULL,
    window_start_ms BIGINT NOT NULL,
    hits INT NOT NULL,
    PRIMARY KEY (client_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
