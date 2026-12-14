package com.computelink.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.LocalDateTime;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "human_drafts")
public class HumanDraft {

    @Id
    @Column(nullable = false, length = 32)
    private String id;

    @Column(name = "task_id", nullable = false, length = 32)
    private String taskId;

    @Column(name = "worker_id", nullable = false, length = 32)
    private String workerId;

    @JdbcTypeCode(SqlTypes.LONGVARCHAR)
    @Column(name = "draft_text", nullable = false)
    private String draftText;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getTaskId() { return taskId; }
    public void setTaskId(String taskId) { this.taskId = taskId; }
    public String getWorkerId() { return workerId; }
    public void setWorkerId(String workerId) { this.workerId = workerId; }
    public String getDraftText() { return draftText; }
    public void setDraftText(String draftText) { this.draftText = draftText; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
}
