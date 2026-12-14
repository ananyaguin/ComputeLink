package com.computelink.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.time.LocalDateTime;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "import_packages")
public class ImportPackage {

    public static final String UPLOADED = "uploaded";
    public static final String VALIDATED = "validated";
    public static final String INVALID = "invalid";
    public static final String CONFIRMED = "confirmed";

    @Id
    @Column(length = 32)
    private String id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "session_id", nullable = false)
    private Session session;

    @Column(nullable = false, length = 24)
    private String status = UPLOADED;

    @Column(nullable = false, length = 32)
    private String workload;

    @Column(nullable = false, length = 80)
    private String name;

    @Column(name = "format_version", nullable = false)
    private int formatVersion;

    @JdbcTypeCode(SqlTypes.LONGVARCHAR)
    @Column(name = "manifest_json", nullable = false)
    private String manifestJson;

    @JdbcTypeCode(SqlTypes.LONGVARCHAR)
    @Column(name = "preview_json", nullable = false)
    private String previewJson;

    @Column(name = "storage_path", nullable = false, length = 500)
    private String storagePath;

    @Column(name = "package_checksum", nullable = false, length = 64)
    private String packageChecksum;

    @Column(name = "total_units", nullable = false)
    private int totalUnits;

    @Column(name = "completed_units", nullable = false)
    private int completedUnits;

    @Column(name = "remaining_units", nullable = false)
    private int remainingUnits;

    @Column(name = "validation_ok", nullable = false)
    private boolean validationOk;

    @Column(name = "validation_message", nullable = false, length = 500)
    private String validationMessage = "";

    @Column(name = "confirmed_job_id", length = 32)
    private String confirmedJobId;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @Column(name = "confirmed_at")
    private LocalDateTime confirmedAt;

    public String getId() {
        return id;
    }

    public void setId(String id) {
        this.id = id;
    }

    public Session getSession() {
        return session;
    }

    public void setSession(Session session) {
        this.session = session;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public String getWorkload() {
        return workload;
    }

    public void setWorkload(String workload) {
        this.workload = workload;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public int getFormatVersion() {
        return formatVersion;
    }

    public void setFormatVersion(int formatVersion) {
        this.formatVersion = formatVersion;
    }

    public String getManifestJson() {
        return manifestJson;
    }

    public void setManifestJson(String manifestJson) {
        this.manifestJson = manifestJson;
    }

    public String getPreviewJson() {
        return previewJson;
    }

    public void setPreviewJson(String previewJson) {
        this.previewJson = previewJson;
    }

    public String getStoragePath() {
        return storagePath;
    }

    public void setStoragePath(String storagePath) {
        this.storagePath = storagePath;
    }

    public String getPackageChecksum() {
        return packageChecksum;
    }

    public void setPackageChecksum(String packageChecksum) {
        this.packageChecksum = packageChecksum;
    }

    public int getTotalUnits() {
        return totalUnits;
    }

    public void setTotalUnits(int totalUnits) {
        this.totalUnits = totalUnits;
    }

    public int getCompletedUnits() {
        return completedUnits;
    }

    public void setCompletedUnits(int completedUnits) {
        this.completedUnits = completedUnits;
    }

    public int getRemainingUnits() {
        return remainingUnits;
    }

    public void setRemainingUnits(int remainingUnits) {
        this.remainingUnits = remainingUnits;
    }

    public boolean isValidationOk() {
        return validationOk;
    }

    public void setValidationOk(boolean validationOk) {
        this.validationOk = validationOk;
    }

    public String getValidationMessage() {
        return validationMessage;
    }

    public void setValidationMessage(String validationMessage) {
        this.validationMessage = validationMessage;
    }

    public String getConfirmedJobId() {
        return confirmedJobId;
    }

    public void setConfirmedJobId(String confirmedJobId) {
        this.confirmedJobId = confirmedJobId;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }

    public LocalDateTime getConfirmedAt() {
        return confirmedAt;
    }

    public void setConfirmedAt(LocalDateTime confirmedAt) {
        this.confirmedAt = confirmedAt;
    }
}
