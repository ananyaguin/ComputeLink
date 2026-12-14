package com.computelink.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;

public final class Wire {

    private Wire() {
    }

    public record ReconnectRequest(@NotBlank @Size(min = 10, max = 200) String token) {
    }

    public record JoinRequest(
            @NotBlank @Size(min = 10, max = 200) String token,
            @Size(max = 40) String displayName,
            @Min(1) @Max(256) Integer hardwareConcurrency,
            @DecimalMin("0") @DecimalMax("512") Double deviceMemoryGb,
            @DecimalMin("0") @DecimalMax("120000") Double benchmarkMs,
            @DecimalMin("0") @DecimalMax("600000") Double lastTaskMs,
            @Size(max = 300) String userAgent,
            @Size(max = 40) String browser,
            @Size(max = 16) String deviceType,
            Boolean consent,
            @Min(1) @Max(4) Integer contributionLimit,
            Boolean gpuAvailable
    ) {
    }

    public record CapabilityRequest(
            @Min(1) @Max(256) Integer hardwareConcurrency,
            @DecimalMin("0") @DecimalMax("512") Double deviceMemoryGb,
            @DecimalMin("0") @DecimalMax("120000") Double benchmarkMs,
            @DecimalMin("0") @DecimalMax("600000") Double lastTaskMs,
            @Size(max = 300) String userAgent,
            @Size(max = 40) String browser,
            @Size(max = 16) String deviceType,
            Boolean gpuAvailable
    ) {
    }

    public record JobRequest(
            @NotBlank @Size(max = 60) String name,
            String kind,
            @Min(1) @Max(100_000_000) Integer totalUnits,
            @Min(1) @Max(2_000_000) Integer chunkSize,
            @Min(48) @Max(4096) Integer width,
            @Min(48) @Max(4096) Integer height,
            @Min(16) @Max(200) Integer maxIter,
            @Min(1) @Max(500) Integer tiles,
            @Min(1) @Max(16) Integer zoom,
            @Size(max = 16) String quality,
            Boolean publish,
            @Size(max = 32) String projectId,
            @Size(max = 500) String summary,
            @Min(1) @Max(256) Integer minCores,
            @DecimalMin("0") @DecimalMax("512") Double minMemoryGb,
            Boolean requiresGpu,
            @Size(max = 16) String workMode,
            @Size(max = 20_000) String sourceText
    ) {
    }

    public record AttemptRequest(
            @NotBlank @Size(min = 8, max = 32) String attemptId,
            @NotBlank @Size(min = 8, max = 80) String leaseToken,
            @DecimalMin("0") @DecimalMax("1") Double fraction,
            @Min(0) Long value,
            @DecimalMin("0") @DecimalMax("600000") Double elapsedMs,
            @Size(max = 250_000) String pixels
    ) {
    }

    public record DisconnectRequest(@NotBlank @Size(min = 8, max = 32) String workerId) {
    }

    public record SettingsRequest(
            @DecimalMin("1") @DecimalMax("30") double heartbeatIntervalS,
            @DecimalMin("3") @DecimalMax("180") double heartbeatTimeoutS,
            @DecimalMin("1") @DecimalMax("300") double leaseS,
            @Min(1) @Max(168) int joinTokenTtlHours,
            @Min(1_000) @Max(2_000_000) int maxChunk,
            @Min(1) @Max(500) int maxTasksPerJob,
            @Min(10_000) @Max(2_000_000) int benchmarkIters,
            @Min(1) @Max(4) int maxInflight
    ) {
    }

    public record JoinInfo(
            String sessionId,
            String name,
            String description,
            String status,
            String workDescription,
            String consent,
            int connectedWorkers,
            String joinTokenExpiresAt
    ) {
    }

    public record JoinResult(
            String workerId,
            String workerToken,
            String displayName,
            String sessionStatus,
            double heartbeatIntervalS,
            int benchmarkIters
    ) {
    }

    public record MembershipView(
            String sessionId,
            String name,
            String sessionStatus,
            String membership,
            String workerId,
            String displayName,
            boolean paused,
            double heartbeatIntervalS,
            int benchmarkIters,
            Double benchmarkMs,
            int completedTasks
    ) {
    }

    public record WorkerView(
            String id,
            String sessionId,
            String displayName,
            String status,
            boolean socketConnected,
            boolean paused,
            int missedHeartbeats,
            String lastSeenAt,
            String joinedAt,
            String leftAt,
            String browser,
            String deviceType,
            String userAgent,
            Integer hardwareConcurrency,
            Double deviceMemoryGb,
            Double benchmarkMs,
            Double lastTaskMs,
            boolean gpuAvailable
    ) {
    }

    public record HeartbeatView(
            boolean ok,
            String status,
            int missedHeartbeats,
            double heartbeatIntervalS,
            String sessionStatus,
            String serverTime,
            int maxInflight,
            int completedTasks
    ) {
    }

    public record JobView(
            String id,
            String sessionId,
            String name,
            String kind,
            String status,
            int totalUnits,
            int chunkSize,
            long seed,
            Map<String, Object> params,
            int taskCount,
            int completedTasks,
            int failedTasks,
            String createdAt,
            String completedAt,
            Object assembled,
            String projectId,
            String projectName,
            String category,
            String summary,
            boolean published,
            boolean paused,
            String workloadVersion,
            Map<String, Object> requirements,
            String workMode
    ) {
    }

    public record AttemptView(
            String id,
            String workerId,
            int attemptNumber,
            String status,
            String startedAt,
            String finishedAt,
            Boolean resultValid,
            Long resultValue,
            Double elapsedMs,
            String reason
    ) {
    }

    public record TaskView(
            String id,
            String jobId,
            String status,
            String assignedWorkerId,
            int attemptNumber,
            String leaseExpiresAt,
            int startUnit,
            int endUnit,
            String createdAt,
            String startedAt,
            String completedAt,
            String resultId,
            List<AttemptView> attempts,
            Integer checkpointStep,
            Long checkpointSum
    ) {
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record ClaimedTask(
            String taskId,
            String jobId,
            String attemptId,
            int attemptNumber,
            String leaseToken,
            String leaseExpiresAt,
            String kind,
            int start,
            int end,
            long seed,
            Integer width,
            Integer height,
            Integer maxIter,
            Integer cols,
            Integer rows,
            Integer zoom,
            Integer tile,
            Integer x0,
            Integer y0,
            Integer x1,
            Integer y1,
            Integer checkpointStep,
            Long checkpointSum,
            String text,
            String draft,
            String instructions
    ) {
    }

    public record CheckpointRequest(
            @NotBlank @Size(min = 8, max = 32) String attemptId,
            @NotBlank @Size(min = 8, max = 80) String leaseToken,
            @Min(0) @Max(1_000_000_000) int step,
            @Min(0) long sum
    ) {
    }

    public record ClaimView(ClaimedTask task) {
    }

    public record ResultView(boolean valid, String status, String taskId, String reason) {
    }

    public record ProgressView(boolean ok, String status, String leaseExpiresAt) {
    }

    public record ReleaseView(boolean ok, String status) {
    }

    public record RecoverView(int workersMarkedOffline, int tasksRequeued) {
    }

    public record SettingsView(
            double heartbeatIntervalS,
            double heartbeatTimeoutS,
            double leaseS,
            int joinTokenTtlHours,
            int maxChunk,
            int maxTasksPerJob,
            int benchmarkIters,
            int maxInflight
    ) {
    }

    public record ConfigView(String lanIp, int frontendPort, int backendPort, String note, String scheduler) {
    }

    public record ScheduleReport(
            String scheduler,
            int tasks,
            int completed,
            int failed,
            int retried,
            Double averageElapsedMs,
            String note
    ) {
    }

    public record EventView(int id, String level, String kind, String message, String createdAt) {
    }

    public record TileView(int index, int x0, int y0, int x1, int y1, String pixels, String workerId) {
    }

    public record JoinLinkView(String joinUrl, String lanIp, String joinTokenExpiresAt) {
    }

    public record DisconnectView(boolean ok, String workerId, String status) {
    }

    public record ParticipantView(
            String userId,
            String email,
            String displayName,
            String role,
            String workerId,
            String consentedAt,
            String removedAt
    ) {
    }

    public record ProjectView(String id, String sessionId, String name, String description, String createdAt) {
    }

    public record WorkloadView(
            String id,
            String version,
            String category,
            String categoryLabel,
            String name,
            String description,
            boolean executable,
            boolean checkpoint,
            boolean gpu,
            int minCores,
            List<String> fields,
            String unavailableReason
    ) {
    }

    public record OfferView(
            String jobId,
            String projectName,
            String jobName,
            String category,
            String categoryLabel,
            String kind,
            String explanation,
            String purpose,
            String calculates,
            String inputNote,
            String outputNote,
            String privacy,
            String requirementsNote,
            String checkpointNote,
            int minCores,
            Double minMemoryGb,
            boolean gpu,
            boolean eligible,
            String eligibility,
            boolean accepted,
            boolean contributing,
            int contributionLimit,
            int taskCount,
            int completedTasks,
            String status,
            String workMode
    ) {
    }

    public record AssessmentView(
            String source,
            boolean suitable,
            String summary,
            String taskSize,
            String gpu,
            String duration,
            List<String> warnings
    ) {
    }

    public record SubmissionView(
            String id,
            String taskId,
            String jobId,
            String jobName,
            String kind,
            String workMode,
            String workerId,
            String contributor,
            String status,
            String body,
            String createdAt,
            List<ReviewEventView> history
    ) {
    }

    public record ReviewEventView(String action, String note, String createdAt) {
    }

    public record NoticeView(Integer id, String kind, String message, String createdAt, boolean read) {
    }

    public record AssistantView(String source, String answer, List<String> evidence) {
    }

    public record TextBody(
            @NotBlank @Size(max = 20_000) String body,
            @NotBlank @Size(min = 8, max = 32) String attemptId,
            @NotBlank @Size(min = 8, max = 80) String leaseToken
    ) {
    }

    public record NoteBody(@Size(max = 500) String note) {
    }

    public record AskBody(@NotBlank @Size(max = 500) String question) {
    }

    public record WorkItem(
            String taskId,
            String jobId,
            String jobName,
            String kind,
            String status,
            int start,
            int end,
            int attemptNumber,
            String startedAt,
            String finishedAt,
            Boolean resultValid
    ) {
    }

    public record MemberSessionView(
            String id,
            String name,
            String description,
            String status,
            String role,
            int participants,
            int online,
            int offline,
            int jobs,
            int pendingTasks,
            int runningTasks,
            int completedTasks,
            int failedTasks
    ) {
    }
}
