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
@Table(name = "benchmark_trials")
public class BenchmarkTrial {

    @Id
    @Column(nullable = false, length = 32)
    private String id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "session_id", nullable = false)
    private Session session;

    @Column(name = "job_id", length = 32)
    private String jobId;

    @Column(nullable = false, length = 16)
    private String mode;

    @Column(nullable = false, length = 32)
    private String workload;

    @Column(name = "worker_count", nullable = false)
    private int workerCount;

    @Column(name = "task_count", nullable = false)
    private int taskCount;

    @Column(name = "completed_tasks", nullable = false)
    private int completedTasks;

    @Column(name = "failed_tasks", nullable = false)
    private int failedTasks;

    @Column(name = "straggler_events", nullable = false)
    private int stragglerEvents;

    @Column(name = "wall_ms")
    private Double wallMs;

    @Column(name = "median_task_ms")
    private Double medianTaskMs;

    @Column(name = "average_task_ms")
    private Double averageTaskMs;

    @Column(name = "single_device_baseline_ms")
    private Double singleDeviceBaselineMs;

    @Column(nullable = false, length = 500)
    private String note = "";

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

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

    public String getJobId() {
        return jobId;
    }

    public void setJobId(String jobId) {
        this.jobId = jobId;
    }

    public String getMode() {
        return mode;
    }

    public void setMode(String mode) {
        this.mode = mode;
    }

    public String getWorkload() {
        return workload;
    }

    public void setWorkload(String workload) {
        this.workload = workload;
    }

    public int getWorkerCount() {
        return workerCount;
    }

    public void setWorkerCount(int workerCount) {
        this.workerCount = workerCount;
    }

    public int getTaskCount() {
        return taskCount;
    }

    public void setTaskCount(int taskCount) {
        this.taskCount = taskCount;
    }

    public int getCompletedTasks() {
        return completedTasks;
    }

    public void setCompletedTasks(int completedTasks) {
        this.completedTasks = completedTasks;
    }

    public int getFailedTasks() {
        return failedTasks;
    }

    public void setFailedTasks(int failedTasks) {
        this.failedTasks = failedTasks;
    }

    public int getStragglerEvents() {
        return stragglerEvents;
    }

    public void setStragglerEvents(int stragglerEvents) {
        this.stragglerEvents = stragglerEvents;
    }

    public Double getWallMs() {
        return wallMs;
    }

    public void setWallMs(Double wallMs) {
        this.wallMs = wallMs;
    }

    public Double getMedianTaskMs() {
        return medianTaskMs;
    }

    public void setMedianTaskMs(Double medianTaskMs) {
        this.medianTaskMs = medianTaskMs;
    }

    public Double getAverageTaskMs() {
        return averageTaskMs;
    }

    public void setAverageTaskMs(Double averageTaskMs) {
        this.averageTaskMs = averageTaskMs;
    }

    public Double getSingleDeviceBaselineMs() {
        return singleDeviceBaselineMs;
    }

    public void setSingleDeviceBaselineMs(Double singleDeviceBaselineMs) {
        this.singleDeviceBaselineMs = singleDeviceBaselineMs;
    }

    public String getNote() {
        return note;
    }

    public void setNote(String note) {
        this.note = note;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }
}
