package com.computelink.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.time.LocalDateTime;

@Entity
@Table(name = "worker_telemetry")
public class WorkerTelemetry {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Integer id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "worker_id", nullable = false)
    private Worker worker;

    @Column(name = "hardware_concurrency")
    private Integer hardwareConcurrency;

    @Column(name = "device_memory_gb")
    private Double deviceMemoryGb;

    @Column(name = "benchmark_ms")
    private Double benchmarkMs;

    @Column(name = "last_task_ms")
    private Double lastTaskMs;

    @Column(name = "user_agent", nullable = false, length = 300)
    private String userAgent = "";

    @Column(nullable = false, length = 40)
    private String browser = "";

    @Column(name = "device_type", nullable = false, length = 16)
    private String deviceType = "unknown";

    @Column(nullable = false, length = 40)
    private String note = "";

    @Column(name = "js_heap_mb")
    private Double jsHeapMb;

    @Column(name = "gpu_adapter", length = 120)
    private String gpuAdapter;

    @Column(name = "coordinator_rtt_ms")
    private Double coordinatorRttMs;

    @Column(name = "profile_version", nullable = false)
    private int profileVersion = 1;

    @Column(name = "gpu_benchmark_ms")
    private Double gpuBenchmarkMs;

    @Column(name = "recorded_at", nullable = false)
    private LocalDateTime recordedAt;

    public WorkerTelemetry() {
    }

    public Integer getId() {
        return id;
    }

    public Worker getWorker() {
        return worker;
    }

    public void setWorker(Worker worker) {
        this.worker = worker;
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

    public String getNote() {
        return note;
    }

    public void setNote(String note) {
        this.note = note;
    }

    public Double getJsHeapMb() {
        return jsHeapMb;
    }

    public void setJsHeapMb(Double jsHeapMb) {
        this.jsHeapMb = jsHeapMb;
    }

    public String getGpuAdapter() {
        return gpuAdapter;
    }

    public void setGpuAdapter(String gpuAdapter) {
        this.gpuAdapter = gpuAdapter;
    }

    public Double getCoordinatorRttMs() {
        return coordinatorRttMs;
    }

    public void setCoordinatorRttMs(Double coordinatorRttMs) {
        this.coordinatorRttMs = coordinatorRttMs;
    }

    public int getProfileVersion() {
        return profileVersion;
    }

    public void setProfileVersion(int profileVersion) {
        this.profileVersion = profileVersion;
    }

    public Double getGpuBenchmarkMs() {
        return gpuBenchmarkMs;
    }

    public void setGpuBenchmarkMs(Double gpuBenchmarkMs) {
        this.gpuBenchmarkMs = gpuBenchmarkMs;
    }

    public LocalDateTime getRecordedAt() {
        return recordedAt;
    }

    public void setRecordedAt(LocalDateTime recordedAt) {
        this.recordedAt = recordedAt;
    }
}
