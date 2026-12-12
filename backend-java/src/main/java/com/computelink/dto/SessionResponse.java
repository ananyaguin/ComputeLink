package com.computelink.dto;

import java.util.Map;

public record SessionResponse(
        String id,
        String name,
        String description,
        String status,
        String createdAt,
        String startedAt,
        String stoppedAt,
        String joinTokenExpiresAt,
        int connectedWorkers,
        int availableWorkers,
        int pausedWorkers,
        int offlineWorkers,
        int leftWorkers,
        int jobCount,
        Map<String, Integer> taskCounts
) {
}
