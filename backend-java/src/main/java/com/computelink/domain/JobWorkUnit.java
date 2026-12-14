package com.computelink.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.time.LocalDateTime;

@Entity
@Table(name = "job_work_units")
public class JobWorkUnit {

    public static final String IMPORTED_VERIFIED = "imported_verified";
    public static final String AWAITING_REVIEW = "awaiting_review";
    public static final String OWNER_VERIFIED = "owner_verified";
    public static final String REJECTED = "rejected";
    public static final String REMAINING = "remaining";

    public static final String SOURCE_IMPORT = "import";
    public static final String SOURCE_CONTRIBUTOR = "contributor";

    @Id
    @Column(length = 32)
    private String id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "job_id", nullable = false)
    private Job job;

    @Column(name = "unit_index", nullable = false)
    private int unitIndex;

    @Column(name = "unit_end", nullable = false)
    private int unitEnd;

    @Column(nullable = false, length = 32)
    private String status;

    @Column(nullable = false, length = 24)
    private String source;

    @Column(length = 64)
    private String checksum;

    @Column(name = "value_u32")
    private Long valueU32;

    @Column(name = "result_id", length = 32)
    private String resultId;

    @Column(name = "asset_id", length = 32)
    private String assetId;

    @Column(name = "submission_id", length = 32)
    private String submissionId;

    @Column(name = "payload_ref", length = 500)
    private String payloadRef;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    public String getId() {
        return id;
    }

    public void setId(String id) {
        this.id = id;
    }

    public Job getJob() {
        return job;
    }

    public void setJob(Job job) {
        this.job = job;
    }

    public int getUnitIndex() {
        return unitIndex;
    }

    public void setUnitIndex(int unitIndex) {
        this.unitIndex = unitIndex;
    }

    public int getUnitEnd() {
        return unitEnd;
    }

    public void setUnitEnd(int unitEnd) {
        this.unitEnd = unitEnd;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public String getSource() {
        return source;
    }

    public void setSource(String source) {
        this.source = source;
    }

    public String getChecksum() {
        return checksum;
    }

    public void setChecksum(String checksum) {
        this.checksum = checksum;
    }

    public Long getValueU32() {
        return valueU32;
    }

    public void setValueU32(Long valueU32) {
        this.valueU32 = valueU32;
    }

    public String getResultId() {
        return resultId;
    }

    public void setResultId(String resultId) {
        this.resultId = resultId;
    }

    public String getAssetId() {
        return assetId;
    }

    public void setAssetId(String assetId) {
        this.assetId = assetId;
    }

    public String getSubmissionId() {
        return submissionId;
    }

    public void setSubmissionId(String submissionId) {
        this.submissionId = submissionId;
    }

    public String getPayloadRef() {
        return payloadRef;
    }

    public void setPayloadRef(String payloadRef) {
        this.payloadRef = payloadRef;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(LocalDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }
}
