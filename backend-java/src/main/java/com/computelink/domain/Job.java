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
@Table(name = "jobs")
public class Job {

    public static final String DRAFT = "draft";
    public static final String QUEUED = "queued";
    public static final String RUNNING = "running";
    public static final String COMPLETED = "completed";
    public static final String NEEDS_ATTENTION = "needs_attention";
    public static final String CANCELLED = "cancelled";

    @Id
    @Column(nullable = false, length = 32)
    private String id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "session_id", nullable = false)
    private Session session;

    @Column(nullable = false, length = 60)
    private String name;

    @Column(nullable = false, length = 32)
    private String kind;

    @Column(nullable = false, length = 24)
    private String status = QUEUED;

    @Column(name = "total_units", nullable = false)
    private int totalUnits;

    @Column(name = "chunk_size", nullable = false)
    private int chunkSize;

    // Unsigned 32-bit. A Java int cannot hold every hash-chain seed.
    @Column(nullable = false)
    private long seed;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "project_id")
    private Project project;

    @Column(name = "work_mode", nullable = false, length = 24)
    private String workMode = "automatic";

    @Column(nullable = false, length = 40)
    private String category = "mathematical";

    @Column(nullable = false, length = 500)
    private String summary = "";

    @Column(nullable = false)
    private boolean published = true;

    @Column(nullable = false)
    private boolean paused;

    @Column(name = "workload_version", nullable = false, length = 16)
    private String workloadVersion = "1";

    @JdbcTypeCode(SqlTypes.LONGVARCHAR)
    @Column(name = "requirements_json")
    private String requirementsJson;

    @JdbcTypeCode(SqlTypes.LONGVARCHAR)
    @Column(name = "params_json")
    private String paramsJson;

    @JdbcTypeCode(SqlTypes.LONGVARCHAR)
    @Column(name = "assembled_json")
    private String assembledJson;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @Column(name = "completed_at")
    private LocalDateTime completedAt;

    @Column(name = "imported_completed_units", nullable = false)
    private int importedCompletedUnits;

    @Column(name = "require_owner_verification", nullable = false)
    private boolean requireOwnerVerification;

    @Column(name = "import_package_id", length = 32)
    private String importPackageId;

    @JdbcTypeCode(SqlTypes.LONGVARCHAR)
    @Column(name = "official_manifest_json")
    private String officialManifestJson;

    public Job() {
    }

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

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getKind() {
        return kind;
    }

    public void setKind(String kind) {
        this.kind = kind;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public int getTotalUnits() {
        return totalUnits;
    }

    public void setTotalUnits(int totalUnits) {
        this.totalUnits = totalUnits;
    }

    public int getChunkSize() {
        return chunkSize;
    }

    public void setChunkSize(int chunkSize) {
        this.chunkSize = chunkSize;
    }

    public long getSeed() {
        return seed;
    }

    public void setSeed(long seed) {
        this.seed = seed;
    }

    public String getParamsJson() {
        return paramsJson;
    }

    public void setParamsJson(String paramsJson) {
        this.paramsJson = paramsJson;
    }

    public String getAssembledJson() {
        return assembledJson;
    }

    public void setAssembledJson(String assembledJson) {
        this.assembledJson = assembledJson;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }

    public LocalDateTime getCompletedAt() {
        return completedAt;
    }

    public void setCompletedAt(LocalDateTime completedAt) {
        this.completedAt = completedAt;
    }

    public Project getProject() {
        return project;
    }

    public void setProject(Project project) {
        this.project = project;
    }

    public String getWorkMode() {
        return workMode;
    }

    public void setWorkMode(String workMode) {
        this.workMode = workMode;
    }

    public String getCategory() {
        return category;
    }

    public void setCategory(String category) {
        this.category = category;
    }

    public String getSummary() {
        return summary;
    }

    public void setSummary(String summary) {
        this.summary = summary;
    }

    public boolean isPublished() {
        return published;
    }

    public void setPublished(boolean published) {
        this.published = published;
    }

    public boolean isPaused() {
        return paused;
    }

    public void setPaused(boolean paused) {
        this.paused = paused;
    }

    public String getWorkloadVersion() {
        return workloadVersion;
    }

    public void setWorkloadVersion(String workloadVersion) {
        this.workloadVersion = workloadVersion;
    }

    public String getRequirementsJson() {
        return requirementsJson;
    }

    public void setRequirementsJson(String requirementsJson) {
        this.requirementsJson = requirementsJson;
    }

    public int getImportedCompletedUnits() {
        return importedCompletedUnits;
    }

    public void setImportedCompletedUnits(int importedCompletedUnits) {
        this.importedCompletedUnits = importedCompletedUnits;
    }

    public boolean isRequireOwnerVerification() {
        return requireOwnerVerification;
    }

    public void setRequireOwnerVerification(boolean requireOwnerVerification) {
        this.requireOwnerVerification = requireOwnerVerification;
    }

    public String getImportPackageId() {
        return importPackageId;
    }

    public void setImportPackageId(String importPackageId) {
        this.importPackageId = importPackageId;
    }

    public String getOfficialManifestJson() {
        return officialManifestJson;
    }

    public void setOfficialManifestJson(String officialManifestJson) {
        this.officialManifestJson = officialManifestJson;
    }
}
