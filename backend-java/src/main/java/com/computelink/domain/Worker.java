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
@Table(name = "workers")
public class Worker {

    @Id
    @Column(nullable = false, length = 32)
    private String id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "session_id", nullable = false)
    private Session session;

    @Column(name = "display_name", nullable = false, length = 40)
    private String displayName;

    @Column(nullable = false)
    private boolean paused;

    @Column(nullable = false)
    private boolean connected = true;

    @Column(name = "left_at")
    private LocalDateTime leftAt;

    @Column(name = "worker_token_hash", nullable = false, length = 64)
    private String workerTokenHash;

    @Column(name = "last_seen_at", nullable = false)
    private LocalDateTime lastSeenAt;

    @Column(name = "missed_heartbeats", nullable = false)
    private int missedHeartbeats;

    @Column(name = "joined_at", nullable = false)
    private LocalDateTime joinedAt;

    @Column(name = "user_agent", nullable = false, length = 300)
    private String userAgent = "";

    @Column(nullable = false, length = 40)
    private String browser = "";

    @Column(name = "device_type", nullable = false, length = 16)
    private String deviceType = "unknown";

    @Column(name = "hardware_concurrency")
    private Integer hardwareConcurrency;

    @Column(name = "device_memory_gb")
    private Double deviceMemoryGb;

    @Column(name = "benchmark_ms")
    private Double benchmarkMs;

    @Column(name = "last_task_ms")
    private Double lastTaskMs;

    @Column(name = "contribution_limit")
    private Integer contributionLimit;

    @Column(name = "gpu_available", nullable = false)
    private boolean gpuAvailable;

    public Worker() {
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

    public String getDisplayName() {
        return displayName;
    }

    public void setDisplayName(String displayName) {
        this.displayName = displayName;
    }

    public boolean isPaused() {
        return paused;
    }

    public void setPaused(boolean paused) {
        this.paused = paused;
    }

    public boolean isConnected() {
        return connected;
    }

    public void setConnected(boolean connected) {
        this.connected = connected;
    }

    public LocalDateTime getLeftAt() {
        return leftAt;
    }

    public void setLeftAt(LocalDateTime leftAt) {
        this.leftAt = leftAt;
    }

    public String getWorkerTokenHash() {
        return workerTokenHash;
    }

    public void setWorkerTokenHash(String workerTokenHash) {
        this.workerTokenHash = workerTokenHash;
    }

    public LocalDateTime getLastSeenAt() {
        return lastSeenAt;
    }

    public void setLastSeenAt(LocalDateTime lastSeenAt) {
        this.lastSeenAt = lastSeenAt;
    }

    public int getMissedHeartbeats() {
        return missedHeartbeats;
    }

    public void setMissedHeartbeats(int missedHeartbeats) {
        this.missedHeartbeats = missedHeartbeats;
    }

    public LocalDateTime getJoinedAt() {
        return joinedAt;
    }

    public void setJoinedAt(LocalDateTime joinedAt) {
        this.joinedAt = joinedAt;
    }

    public String getUserAgent() {
        return userAgent;
    }

    public void setUserAgent(String userAgent) {
        this.userAgent = userAgent;
    }

    public String getBrowser() {
        return browser;
    }

    public void setBrowser(String browser) {
        this.browser = browser;
    }

    public String getDeviceType() {
        return deviceType;
    }

    public void setDeviceType(String deviceType) {
        this.deviceType = deviceType;
    }

    public Integer getHardwareConcurrency() {
        return hardwareConcurrency;
    }

    public void setHardwareConcurrency(Integer hardwareConcurrency) {
        this.hardwareConcurrency = hardwareConcurrency;
    }

    public Double getDeviceMemoryGb() {
        return deviceMemoryGb;
    }

    public void setDeviceMemoryGb(Double deviceMemoryGb) {
        this.deviceMemoryGb = deviceMemoryGb;
    }

    public Double getBenchmarkMs() {
        return benchmarkMs;
    }

    public void setBenchmarkMs(Double benchmarkMs) {
        this.benchmarkMs = benchmarkMs;
    }

    public Double getLastTaskMs() {
        return lastTaskMs;
    }

    public void setLastTaskMs(Double lastTaskMs) {
        this.lastTaskMs = lastTaskMs;
    }

    public Integer getContributionLimit() {
        return contributionLimit;
    }

    public void setContributionLimit(Integer contributionLimit) {
        this.contributionLimit = contributionLimit;
    }

    public boolean isGpuAvailable() {
        return gpuAvailable;
    }

    public void setGpuAvailable(boolean gpuAvailable) {
        this.gpuAvailable = gpuAvailable;
    }
}
