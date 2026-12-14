package com.computelink.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.io.Serializable;
import java.time.LocalDateTime;
import java.util.Objects;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "human_drafts")
@IdClass(HumanDraft.Key.class)
public class HumanDraft {

    @Id
    @Column(name = "task_id", nullable = false, length = 32)
    private String taskId;

    @Id
    @Column(name = "worker_id", nullable = false, length = 32)
    private String workerId;

    @JdbcTypeCode(SqlTypes.LONGVARCHAR)
    @Column(nullable = false)
    private String body;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    public HumanDraft() {
    }

    public String getTaskId() {
        return taskId;
    }

    public void setTaskId(String taskId) {
        this.taskId = taskId;
    }

    public String getWorkerId() {
        return workerId;
    }

    public void setWorkerId(String workerId) {
        this.workerId = workerId;
    }

    public String getBody() {
        return body;
    }

    public void setBody(String body) {
        this.body = body;
    }

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(LocalDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }

    public static class Key implements Serializable {
        private String taskId;
        private String workerId;

        public Key() {
        }

        public Key(String taskId, String workerId) {
            this.taskId = taskId;
            this.workerId = workerId;
        }

        public String getTaskId() {
            return taskId;
        }

        public String getWorkerId() {
            return workerId;
        }

        @Override
        public boolean equals(Object other) {
            if (!(other instanceof Key key)) {
                return false;
            }
            return Objects.equals(taskId, key.taskId) && Objects.equals(workerId, key.workerId);
        }

        @Override
        public int hashCode() {
            return Objects.hash(taskId, workerId);
        }
    }
}
