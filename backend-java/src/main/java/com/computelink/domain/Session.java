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
@Table(name = "sessions")
public class Session {

    public static final String CREATED = "created";
    public static final String ACTIVE = "active";
    public static final String PAUSED = "paused";
    public static final String COMPLETED = "completed";
    public static final String STOPPED = "stopped";

    @Id
    @Column(nullable = false, length = 32)
    private String id;

    @Column(nullable = false, length = 60)
    private String name;

    @Column(nullable = false, length = 160)
    private String description = "";

    @Column(nullable = false, length = 16)
    private String status = CREATED;

    @Column(name = "join_token_hash", nullable = false, length = 64)
    private String joinTokenHash;

    @Column(name = "join_token_expires_at", nullable = false)
    private LocalDateTime joinTokenExpiresAt;

    @Column(name = "master_token_hash", nullable = false, length = 64)
    private String masterTokenHash;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @Column(name = "started_at")
    private LocalDateTime startedAt;

    @Column(name = "stopped_at")
    private LocalDateTime stoppedAt;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "owner_user_id")
    private User owner;

    @Column(name = "max_participants")
    private Integer maxParticipants;

    public Session() {
    }

    public String getId() {
        return id;
    }

    public void setId(String id) {
        this.id = id;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getDescription() {
        return description;
    }

    public void setDescription(String description) {
        this.description = description;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public String getJoinTokenHash() {
        return joinTokenHash;
    }

    public void setJoinTokenHash(String joinTokenHash) {
        this.joinTokenHash = joinTokenHash;
    }

    public LocalDateTime getJoinTokenExpiresAt() {
        return joinTokenExpiresAt;
    }

    public void setJoinTokenExpiresAt(LocalDateTime joinTokenExpiresAt) {
        this.joinTokenExpiresAt = joinTokenExpiresAt;
    }

    public String getMasterTokenHash() {
        return masterTokenHash;
    }

    public void setMasterTokenHash(String masterTokenHash) {
        this.masterTokenHash = masterTokenHash;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }

    public LocalDateTime getStartedAt() {
        return startedAt;
    }

    public void setStartedAt(LocalDateTime startedAt) {
        this.startedAt = startedAt;
    }

    public LocalDateTime getStoppedAt() {
        return stoppedAt;
    }

    public void setStoppedAt(LocalDateTime stoppedAt) {
        this.stoppedAt = stoppedAt;
    }

    public User getOwner() {
        return owner;
    }

    public void setOwner(User owner) {
        this.owner = owner;
    }

    public Integer getMaxParticipants() {
        return maxParticipants;
    }

    public void setMaxParticipants(Integer maxParticipants) {
        this.maxParticipants = maxParticipants;
    }
}
