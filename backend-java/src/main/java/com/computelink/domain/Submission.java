package com.computelink.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.LocalDateTime;

@Entity
@Table(name = "submissions")
public class Submission {

    public static final String AWAITING = "awaiting_owner_review";
    public static final String REVISION = "revision_requested";
    public static final String APPROVED = "approved";
    public static final String REJECTED = "rejected";

    @Id
    @Column(nullable = false, length = 32)
    private String id;

    @Column(name = "session_id", nullable = false, length = 32)
    private String sessionId;

    @Column(name = "job_id", nullable = false, length = 32)
    private String jobId;

    @Column(name = "task_id", nullable = false, length = 32)
    private String taskId;

    @Column(name = "attempt_id", nullable = false, length = 32)
    private String attemptId;

    @Column(name = "result_id", nullable = false, length = 32)
    private String resultId;

    @Column(name = "worker_id", nullable = false, length = 32)
    private String workerId;

    @Column(name = "work_mode", nullable = false, length = 24)
    private String workMode;

    @Column(name = "review_status", nullable = false, length = 32)
    private String reviewStatus;

    @Column(name = "validation_valid", nullable = false)
    private boolean validationValid;

    @Column(name = "validation_reason", nullable = false, length = 200)
    private String validationReason = "";

    @Column(name = "contributor_notes", nullable = false, length = 1000)
    private String contributorNotes = "";

    @Column(name = "owner_notes", nullable = false, length = 1000)
    private String ownerNotes = "";

    @Column(name = "revision_of", length = 32)
    private String revisionOf;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    @Column(name = "reviewed_at")
    private LocalDateTime reviewedAt;

    @Column(name = "reviewed_by", length = 32)
    private String reviewedBy;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getSessionId() { return sessionId; }
    public void setSessionId(String sessionId) { this.sessionId = sessionId; }
    public String getJobId() { return jobId; }
    public void setJobId(String jobId) { this.jobId = jobId; }
    public String getTaskId() { return taskId; }
    public void setTaskId(String taskId) { this.taskId = taskId; }
    public String getAttemptId() { return attemptId; }
    public void setAttemptId(String attemptId) { this.attemptId = attemptId; }
    public String getResultId() { return resultId; }
    public void setResultId(String resultId) { this.resultId = resultId; }
    public String getWorkerId() { return workerId; }
    public void setWorkerId(String workerId) { this.workerId = workerId; }
    public String getWorkMode() { return workMode; }
    public void setWorkMode(String workMode) { this.workMode = workMode; }
    public String getReviewStatus() { return reviewStatus; }
    public void setReviewStatus(String reviewStatus) { this.reviewStatus = reviewStatus; }
    public boolean isValidationValid() { return validationValid; }
    public void setValidationValid(boolean validationValid) { this.validationValid = validationValid; }
    public String getValidationReason() { return validationReason; }
    public void setValidationReason(String validationReason) { this.validationReason = validationReason; }
    public String getContributorNotes() { return contributorNotes; }
    public void setContributorNotes(String contributorNotes) { this.contributorNotes = contributorNotes; }
    public String getOwnerNotes() { return ownerNotes; }
    public void setOwnerNotes(String ownerNotes) { this.ownerNotes = ownerNotes; }
    public String getRevisionOf() { return revisionOf; }
    public void setRevisionOf(String revisionOf) { this.revisionOf = revisionOf; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
    public LocalDateTime getReviewedAt() { return reviewedAt; }
    public void setReviewedAt(LocalDateTime reviewedAt) { this.reviewedAt = reviewedAt; }
    public String getReviewedBy() { return reviewedBy; }
    public void setReviewedBy(String reviewedBy) { this.reviewedBy = reviewedBy; }
}
