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
            Boolean gpuAvailable,
            @DecimalMin("0") @DecimalMax("65536") Double jsHeapMb,
            @Size(max = 120) String gpuAdapter,
            @DecimalMin("0") @DecimalMax("120000") Double coordinatorRttMs,
            @Min(1) @Max(100) Integer profileVersion,
            @DecimalMin("0") @DecimalMax("120000") Double gpuBenchmarkMs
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
            @Size(max = 24) String workMode,
            List<@Size(max = 4000) String> records,
            @Size(max = 32) String assetId,
            @Size(max = 24) String operation,
            @Size(max = 24) String scene,
            @Min(1) @Max(4) Integer samples,
            @Min(0) @Max(32) Integer overlap,
            @Min(1) @Max(600) Integer frameCount,
            @DecimalMin("0.1") @DecimalMax("60") Double fps,
            @Min(1) @Max(64) Integer framesPerTask
    ) {
    }

    public record AttemptRequest(
            @NotBlank @Size(min = 8, max = 32) String attemptId,
            @NotBlank @Size(min = 8, max = 80) String leaseToken,
            @DecimalMin("0") @DecimalMax("1") Double fraction,
            @Min(0) Long value,
            @DecimalMin("0") @DecimalMax("600000") Double elapsedMs,
            @Size(max = 900_000) String pixels,
            @Size(max = 20_000) String text,
            @Size(max = 1000) String notes
    ) {
    }

    public record AssetView(
            String id,
            String jobId,
            String sessionId,
            String kind,
            String contentType,
            long byteSize,
            String originalName,
            Integer width,
            Integer height,
            Long durationMs,
            String createdAt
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
            String workMode,
            int importedCompletedUnits,
            boolean requireOwnerVerification,
            int officialVerifiedUnits,
            int awaitingVerificationUnits,
            int remainingDistributedUnits
    ) {
    }

    public record ImportPreview(
            String packageId,
            String name,
            String workload,
            int formatVersion,
            int totalUnits,
            int previouslyCompleted,
            int remaining,
            boolean validationOk,
            String validationMessage,
            boolean canContinueAutomatically,
            List<String> uploadedFiles,
            Map<String, Object> config,
            String status
    ) {
    }

    public record ImportConfirmView(String packageId, String jobId, String status, String message) {
    }

    public record JobProgressBreakdown(
            String jobId,
            int importedCompleted,
            int newlyDistributed,
            int inProgress,
            int submittedAwaitingVerification,
            int ownerAccepted,
            int rejectedOrFailed,
            int remaining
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
            String workMode,
            String inputText,
            String operation,
            String assetId,
            Integer overlap,
            Integer samples,
            String scene,
            Double fps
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
            int maxInflight,
            String schedulerMode
    ) {
    }

    public record ConfigView(String lanIp, int frontendPort, int backendPort, String note, String scheduler) {
    }

    public record ScheduleModeRequest(@NotBlank @Size(max = 16) String mode) {
    }

    public record ScheduleModeView(String mode, String source, String note) {
    }

    public record ChaosActionRequest(
            @Size(min = 8, max = 32) String workerId,
            @Size(min = 8, max = 32) String taskId
    ) {
    }

    public record ChaosActionView(boolean ok, String action, String outcome, String taskId, String workerId) {
    }

    public record BenchmarkTrialRequest(
            @NotBlank @Size(max = 16) String mode,
            @NotBlank @Size(max = 32) String workload,
            @Size(max = 32) String jobId,
            @Min(0) @Max(10_000) int workerCount,
            @Min(0) @Max(100_000) int taskCount,
            @Min(0) @Max(100_000) int completedTasks,
            @Min(0) @Max(100_000) int failedTasks,
            @Min(0) @Max(100_000) int stragglerEvents,
            @DecimalMin("0") @DecimalMax("86400000") Double wallMs,
            @DecimalMin("0") @DecimalMax("86400000") Double medianTaskMs,
            @DecimalMin("0") @DecimalMax("86400000") Double averageTaskMs,
            @DecimalMin("0") @DecimalMax("86400000") Double singleDeviceBaselineMs,
            @Size(max = 500) String note
    ) {
    }

    public record BenchmarkTrialView(
            String id,
            String mode,
            String workload,
            String jobId,
            int workerCount,
            int taskCount,
            int completedTasks,
            int failedTasks,
            int stragglerEvents,
            Double wallMs,
            Double medianTaskMs,
            Double averageTaskMs,
            Double singleDeviceBaselineMs,
            String note,
            String createdAt
    ) {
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
            String workMode,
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
            String workMode,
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
            Wire.AssessmentView assessment
    ) {
    }

    public record WorkItem(
            String taskId,
            String jobId,
            String jobName,
            String kind,
            String workMode,
            String status,
            String reviewStatus,
            int start,
            int end,
            int attemptNumber,
            String startedAt,
            String finishedAt,
            Boolean resultValid,
            String inputPreview
    ) {
    }

    public record SubmissionView(
            String id,
            String sessionId,
            String jobId,
            String jobName,
            String taskId,
            String attemptId,
            String resultId,
            String workerId,
            String workerName,
            String contributorUserId,
            String contributorEmail,
            String workMode,
            String kind,
            String reviewStatus,
            boolean validationValid,
            String validationReason,
            String contributorNotes,
            String ownerNotes,
            Long resultValue,
            String payloadPreview,
            Integer attemptNumber,
            Integer taskStart,
            Integer taskEnd,
            Double elapsedMs,
            Integer checkpointStep,
            Long checkpointSum,
            String createdAt,
            String reviewedAt,
            List<ReviewActionView> history
    ) {
    }

    public record ReviewActionView(String id, String action, String note, String actorUserId, String createdAt) {
    }

    public record ReviewRequest(@NotBlank @Size(max = 24) String action, @Size(max = 1000) String note) {
    }

    public record NotificationView(String id, String kind, String title, String body, String sessionId, String createdAt, boolean read) {
    }

    public record AssessmentView(
            boolean suitable,
            String summary,
            String resourceNote,
            String recommendedTaskSize,
            String durationNote,
            String warning,
            String source
    ) {
    }

    public record ScheduleDecisionView(
            String id,
            String taskId,
            String workerId,
            String mode,
            String decision,
            String reason,
            Double predictedMs,
            String createdAt
    ) {
    }

    public record AssistantRequest(@NotBlank @Size(max = 500) String question) {
    }

    public record AssistantReply(String answer, String mode, List<String> evidence) {
    }

    public record ContributorSummary(
            String displayName,
            String email,
            int availableJobs,
            int activeContributions,
            int completedTasks,
            int pendingReviews,
            int approvedSubmissions,
            int rejectedSubmissions,
            String deviceStatus
    ) {
    }

    public record OwnerSummary(
            int projects,
            int publishedJobs,
            int activeWorkers,
            int runningTasks,
            int completedTasks,
            int awaitingReviews,
            int approvedResults,
            int failedTasks,
            int revisionRequested
    ) {
    }

    public record DraftRequest(@NotBlank @Size(max = 20_000) String text) {
    }

    public record DraftView(String taskId, String text, String updatedAt) {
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
