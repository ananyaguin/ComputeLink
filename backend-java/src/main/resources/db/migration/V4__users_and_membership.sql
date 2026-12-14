-- Accounts are separate from invitation tokens and from master or worker credentials.
-- Existing sessions keep a null owner. Existing workers keep a null contribution limit.
-- TiDB-safe: CREATE TABLE IF NOT EXISTS for tables that may already exist after a
-- partial V4 failure; ADD COLUMN and ADD CONSTRAINT are separate ALTER statements
-- (TiDB Error 1072 if a new column and its FK are added in one multi-clause ALTER).

CREATE TABLE IF NOT EXISTS users (
    id CHAR(32) NOT NULL,
    email VARCHAR(254) NOT NULL,
    password_hash VARCHAR(100) NOT NULL,
    display_name VARCHAR(40) NOT NULL,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_tokens (
    id CHAR(32) NOT NULL,
    user_id CHAR(32) NOT NULL,
    token_hash CHAR(64) NOT NULL,
    expires_at DATETIME(3) NOT NULL,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_user_tokens_hash (token_hash),
    KEY idx_user_tokens_user (user_id),
    CONSTRAINT fk_user_tokens_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE sessions
    ADD COLUMN owner_user_id CHAR(32) NULL;

ALTER TABLE sessions
    ADD COLUMN max_participants INT NULL;

ALTER TABLE sessions
    ADD CONSTRAINT fk_sessions_owner FOREIGN KEY (owner_user_id) REFERENCES users (id);

ALTER TABLE workers
    ADD COLUMN contribution_limit INT NULL;

CREATE TABLE session_members (
    id CHAR(32) NOT NULL,
    session_id CHAR(32) NOT NULL,
    user_id CHAR(32) NOT NULL,
    role VARCHAR(16) NOT NULL,
    worker_id CHAR(32) NULL,
    consented_at DATETIME(3) NULL,
    removed_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_session_members_user (session_id, user_id),
    KEY idx_session_members_user (user_id),
    CONSTRAINT fk_session_members_session FOREIGN KEY (session_id) REFERENCES sessions (id),
    CONSTRAINT fk_session_members_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
