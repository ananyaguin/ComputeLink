package com.computelink.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "settings")
public class Settings {

    @Id
    private Integer id;

    @Column(name = "heartbeat_interval_s", nullable = false)
    private double heartbeatIntervalS = 4;

    @Column(name = "heartbeat_timeout_s", nullable = false)
    private double heartbeatTimeoutS = 15;

    @Column(name = "lease_s", nullable = false)
    private double leaseS = 45;

    @Column(name = "join_token_ttl_hours", nullable = false)
    private int joinTokenTtlHours = 12;

    @Column(name = "max_chunk", nullable = false)
    private int maxChunk = 1_000_000;

    @Column(name = "max_tasks_per_job", nullable = false)
    private int maxTasksPerJob = 200;

    @Column(name = "benchmark_iters", nullable = false)
    private int benchmarkIters = 200_000;

    @Column(name = "max_inflight", nullable = false)
    private int maxInflight = 1;

    @Column(name = "scheduler_mode", length = 16)
    private String schedulerMode;

    public Settings() {
    }

    public Integer getId() {
        return id;
    }

    public void setId(Integer id) {
        this.id = id;
    }

    public double getHeartbeatIntervalS() {
        return heartbeatIntervalS;
    }

    public void setHeartbeatIntervalS(double heartbeatIntervalS) {
        this.heartbeatIntervalS = heartbeatIntervalS;
    }

    public double getHeartbeatTimeoutS() {
        return heartbeatTimeoutS;
    }

    public void setHeartbeatTimeoutS(double heartbeatTimeoutS) {
        this.heartbeatTimeoutS = heartbeatTimeoutS;
    }

    public double getLeaseS() {
        return leaseS;
    }

    public void setLeaseS(double leaseS) {
        this.leaseS = leaseS;
    }

    public int getJoinTokenTtlHours() {
        return joinTokenTtlHours;
    }

    public void setJoinTokenTtlHours(int joinTokenTtlHours) {
        this.joinTokenTtlHours = joinTokenTtlHours;
    }

    public int getMaxChunk() {
        return maxChunk;
    }

    public void setMaxChunk(int maxChunk) {
        this.maxChunk = maxChunk;
    }

    public int getMaxTasksPerJob() {
        return maxTasksPerJob;
    }

    public void setMaxTasksPerJob(int maxTasksPerJob) {
        this.maxTasksPerJob = maxTasksPerJob;
    }

    public int getBenchmarkIters() {
        return benchmarkIters;
    }

    public void setBenchmarkIters(int benchmarkIters) {
        this.benchmarkIters = benchmarkIters;
    }

    public int getMaxInflight() {
        return maxInflight;
    }

    public void setMaxInflight(int maxInflight) {
        this.maxInflight = maxInflight;
    }

    public String getSchedulerMode() {
        return schedulerMode;
    }

    public void setSchedulerMode(String schedulerMode) {
        this.schedulerMode = schedulerMode;
    }
}
