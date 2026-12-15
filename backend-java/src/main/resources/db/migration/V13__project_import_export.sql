-- Versioned project import packages and official work-unit progress.
-- Owner-verified / imported units are separate from Java-validated task completion.

-- One column per statement: TiDB cannot place a column AFTER one added in the same ALTER.
ALTER TABLE jobs ADD COLUMN imported_completed_units INT NOT NULL DEFAULT 0 AFTER completed_at;
ALTER TABLE jobs ADD COLUMN require_owner_verification TINYINT(1) NOT NULL DEFAULT 0 AFTER imported_completed_units;
ALTER TABLE jobs ADD COLUMN import_package_id CHAR(32) NULL AFTER require_owner_verification;
ALTER TABLE jobs ADD COLUMN official_manifest_json LONGTEXT NULL AFTER import_package_id;

CREATE TABLE import_packages (
    id CHAR(32) NOT NULL,
    session_id CHAR(32) NOT NULL,
    status VARCHAR(24) NOT NULL,
    workload VARCHAR(32) NOT NULL,
    name VARCHAR(80) NOT NULL,
    format_version INT NOT NULL,
    manifest_json LONGTEXT NOT NULL,
    preview_json LONGTEXT NOT NULL,
    storage_path VARCHAR(500) NOT NULL,
    package_checksum CHAR(64) NOT NULL,
    total_units INT NOT NULL,
    completed_units INT NOT NULL,
    remaining_units INT NOT NULL,
    validation_ok TINYINT(1) NOT NULL DEFAULT 0,
    validation_message VARCHAR(500) NOT NULL DEFAULT '',
    confirmed_job_id CHAR(32) NULL,
    created_at DATETIME(3) NOT NULL,
    confirmed_at DATETIME(3) NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_import_packages_session FOREIGN KEY (session_id) REFERENCES sessions (id),
    INDEX idx_import_packages_session (session_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE job_work_units (
    id CHAR(32) NOT NULL,
    job_id CHAR(32) NOT NULL,
    unit_index INT NOT NULL,
    unit_end INT NOT NULL,
    status VARCHAR(32) NOT NULL,
    source VARCHAR(24) NOT NULL,
    checksum CHAR(64) NULL,
    value_u32 BIGINT NULL,
    result_id CHAR(32) NULL,
    asset_id CHAR(32) NULL,
    submission_id CHAR(32) NULL,
    payload_ref VARCHAR(500) NULL,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_job_work_units_job FOREIGN KEY (job_id) REFERENCES jobs (id),
    UNIQUE KEY uq_job_work_units_job_unit (job_id, unit_index),
    INDEX idx_job_work_units_job_status (job_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
