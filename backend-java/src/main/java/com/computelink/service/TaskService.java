package com.computelink.service;

import com.computelink.compute.ImageOps;
import com.computelink.compute.RenderMath;
import com.computelink.compute.TileMath;
import com.computelink.domain.EventLog;
import com.computelink.domain.Job;
import com.computelink.domain.JobAsset;
import com.computelink.domain.BenchmarkTrial;
import com.computelink.domain.ScheduleDecision;
import com.computelink.domain.ScheduleObservation;
import com.computelink.domain.Session;
import com.computelink.domain.Settings;
import com.computelink.domain.Task;
import com.computelink.domain.TaskCheckpoint;
import com.computelink.domain.TaskAttempt;
import com.computelink.domain.TaskResult;
import com.computelink.domain.Worker;
import com.computelink.domain.WorkerTelemetry;
import java.awt.image.BufferedImage;
import com.computelink.dto.Wire;
import com.computelink.repository.BenchmarkTrialRepository;
import com.computelink.repository.EventLogRepository;
import com.computelink.repository.JobRepository;
import com.computelink.repository.ScheduleDecisionRepository;
import com.computelink.repository.ScheduleObservationRepository;
import com.computelink.repository.TaskCheckpointRepository;
import com.computelink.repository.TaskAttemptRepository;
import com.computelink.repository.TaskRepository;
import com.computelink.repository.TaskResultRepository;
import com.computelink.repository.WorkerRepository;
import com.computelink.repository.WorkerTelemetryRepository;
import com.computelink.workload.Workloads;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class TaskService {

    private static final Logger log = LoggerFactory.getLogger(TaskService.class);
    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {
    };

    private final CoordinatorKit kit;
    private final AiAdvisor advisor;
    private final TaskRepository tasks;
    private final TaskAttemptRepository attempts;
    private final TaskResultRepository results;
    private final JobRepository jobs;
    private final WorkerRepository workers;
    private final WorkerTelemetryRepository telemetry;
    private final EventLogRepository eventLogs;
    private final TaskCheckpointRepository checkpoints;
    private final ScheduleObservationRepository observations;
    private final ScheduleDecisionRepository decisions;
    private final BenchmarkTrialRepository trials;
    private final ObjectMapper json;
    private final ReviewService reviews;
    private final AssetService assets;

    public TaskService(
            CoordinatorKit kit,
            TaskRepository tasks,
            TaskAttemptRepository attempts,
            TaskResultRepository results,
            JobRepository jobs,
            WorkerRepository workers,
            WorkerTelemetryRepository telemetry,
            EventLogRepository eventLogs,
            TaskCheckpointRepository checkpoints,
            ScheduleObservationRepository observations,
            ScheduleDecisionRepository decisions,
            BenchmarkTrialRepository trials,
            ObjectMapper json,
            AiAdvisor advisor,
            ReviewService reviews,
            AssetService assets
    ) {
        this.kit = kit;
        this.advisor = advisor;
        this.checkpoints = checkpoints;
        this.observations = observations;
        this.decisions = decisions;
        this.trials = trials;
        this.tasks = tasks;
        this.attempts = attempts;
        this.results = results;
        this.jobs = jobs;
        this.workers = workers;
        this.telemetry = telemetry;
        this.eventLogs = eventLogs;
        this.json = json;
        this.reviews = reviews;
        this.assets = assets;
    }

    public long completedAttempts(String workerId) {
        return attempts.countByWorker_IdAndStatus(workerId, TaskAttempt.COMPLETED);
    }

    public void saveTelemetry(WorkerTelemetry row) {
        telemetry.save(row);
    }

    @Transactional(readOnly = true)
    public List<Wire.TaskView> list(String sessionId, String masterToken) {
        kit.requireMaster(sessionId, masterToken);
        List<Task> rows = tasks.findByJob_Session_IdOrderByCreatedAtAscStartUnitAsc(sessionId);
        return rows.stream().map(this::view).toList();
    }

    @Transactional(readOnly = true)
    public Wire.TaskView get(String taskId, String masterToken) {
        Task task = tasks.findById(taskId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "task not found"));
        kit.requireMaster(task.getJob().getSession().getId(), masterToken);
        return view(task);
    }

    @Transactional(readOnly = true)
    public List<Wire.EventView> events(String sessionId, String masterToken) {
        kit.requireMaster(sessionId, masterToken);
        return eventLogs.findBySession_IdOrderByIdDesc(sessionId, PageRequest.of(0, 200)).stream()
                .map(row -> new Wire.EventView(row.getId(), row.getLevel(), row.getKind(), row.getMessage(), kit.iso(row.getCreatedAt())))
                .toList();
    }

    @Transactional(readOnly = true)
    public Wire.ScheduleReport scheduleReport(String sessionId, String masterToken) {
        kit.requireMaster(sessionId, masterToken);
        List<Task> rows = tasks.findByJob_Session_IdOrderByCreatedAtAscStartUnitAsc(sessionId);
        int completed = 0;
        int failed = 0;
        int retried = 0;
        for (Task task : rows) {
            if (Task.COMPLETED.equals(task.getStatus())) {
                completed += 1;
            }
            if (Task.FAILED.equals(task.getStatus())) {
                failed += 1;
            }
            if (task.getAttemptNumber() > 1) {
                retried += 1;
            }
        }
        List<String> ids = rows.stream().map(Task::getId).toList();
        double sum = 0;
        int counted = 0;
        if (!ids.isEmpty()) {
            List<String> attemptIds = attempts.findByTask_IdInOrderByAttemptNumberAsc(ids).stream()
                    .filter(attempt -> TaskAttempt.COMPLETED.equals(attempt.getStatus()))
                    .map(TaskAttempt::getId)
                    .toList();
            if (!attemptIds.isEmpty()) {
                for (TaskResult result : results.findByAttempt_IdIn(attemptIds)) {
                    if (result.isValid()) {
                        sum += result.getElapsedMs();
                        counted += 1;
                    }
                }
            }
        }
        return new Wire.ScheduleReport(
                advisor.mode(),
                rows.size(),
                completed,
                failed,
                retried,
                counted == 0 ? null : sum / counted,
                "Figures are for this session and the active scheduler only. They are not a speedup comparison."
        );
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.ClaimView claim(String sessionId, String workerId, String token) {
        long started = System.nanoTime();
        if (workerId == null || workerId.isBlank()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid worker token");
        }
        Worker worker = lockWorker(workerId, token);
        if (!worker.getSession().getId().equals(sessionId)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid worker token");
        }
        Session session = worker.getSession();
        if (!Session.ACTIVE.equals(session.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "session is not active");
        }
        if (worker.isPaused()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "worker is paused");
        }
        Settings prefs = kit.settings();
        LocalDateTime now = kit.now();
        if (touch(worker, now)) {
            kit.log(session, "worker.online", worker.getDisplayName() + " heartbeat resumed");
        }
        for (Task existing : tasks.lockLive(worker.getId())) {
            if (existing.getLeaseExpiresAt() == null || existing.getLeaseExpiresAt().isBefore(now) || existing.getLeaseToken() == null) {
                expire(existing, now, "lease expired");
                refresh(existing.getJob());
            }
        }
        int held = tasks.lockLive(worker.getId()).size();
        int cap = Math.max(1, prefs.getMaxInflight());
        if (worker.getContributionLimit() != null) {
            cap = Math.min(cap, Math.max(1, worker.getContributionLimit()));
        }
        if (held >= cap) {
            kit.publish(session.getId(), "workers");
            return new Wire.ClaimView(null);
        }
        String mode = Schedule.normalize(
                prefs.getSchedulerMode() != null && !prefs.getSchedulerMode().isBlank()
                        ? prefs.getSchedulerMode()
                        : advisor.mode()
        );
        String order = "oldest";
        String why = "Eager claim assigns the oldest pending task to the worker that asks.";
        String decision = "eager";
        Double predictedMs = null;
        if ("rule".equals(mode) || "ai".equals(mode)) {
            order = Schedule.ruleOrder(worker.getBenchmarkMs());
            why = Schedule.ruleReason(worker.getBenchmarkMs());
            decision = "rule".equals(mode) ? "rule" : "deterministic-fallback";
        }
        if ("round_robin".equals(mode)) {
            List<Worker> sessionWorkers = workers.findBySession_IdOrderByJoinedAtAsc(session.getId());
            long mine = completedAttempts(worker.getId());
            boolean peerBehind = sessionWorkers.stream().anyMatch(other ->
                    !other.getId().equals(worker.getId())
                            && AiAdvisor.available(other)
                            && completedAttempts(other.getId()) < mine);
            if (peerBehind) {
                kit.log(session, "schedule.withheld", "strategy=round_robin; another available worker has fewer completed tasks");
                kit.publish(session.getId(), "tasks");
                return new Wire.ClaimView(null);
            }
            why = "Round-robin keeps this claim because no available peer has fewer completed tasks.";
            decision = "round-robin";
        }
        if ("ai".equals(mode)) {
            Task hinted = tasks.findFirstByJob_Session_IdAndStatusInOrderByCreatedAtAscStartUnitAsc(
                    session.getId(),
                    List.of(Task.PENDING, Task.REQUEUED)
            ).orElse(null);
            List<Worker> sessionWorkers = workers.findBySession_IdOrderByJoinedAtAsc(session.getId());
            boolean otherAvailable = sessionWorkers.stream()
                    .anyMatch(other -> !other.getId().equals(worker.getId()) && AiAdvisor.available(other));
            if (hinted != null) {
                // ponytail: the worker row stays locked during this 300ms call. Move it before the lock if claim latency matters.
                AiAdvisor.Advice advice = advisor.advise(
                        worker,
                        sessionWorkers,
                        hinted.getId(),
                        hinted.getJob().getKind(),
                        hinted.getEndUnit() - hinted.getStartUnit(),
                        prefs.getBenchmarkIters(),
                        otherAvailable,
                        held,
                        measuredHistory(session.getId(), hinted.getJob().getKind())
                );
                if (advice.usable() && advice.withhold()) {
                    kit.log(session, "schedule.withheld", "strategy=ai; " + advice.reason());
                    kit.publish(session.getId(), "tasks");
                    return new Wire.ClaimView(null);
                }
                if (advice.usable()) {
                    order = "oldest";
                    why = advice.reason();
                    decision = "ai-assisted";
                    predictedMs = advice.predictedMs();
                } else {
                    why = advice.reason() + " " + why;
                    decision = "deterministic-fallback";
                }
            }
        }
        Task task = null;
        List<String> blocked = new ArrayList<>();
        blocked.add("none");
        for (int pass = 0; pass < 8 && task == null; pass++) {
            List<String> next = switch (order) {
                case "smallest" -> tasks.lockSmallestClaimableId(session.getId(), worker.getId(), blocked);
                case "largest" -> tasks.lockLargestClaimableId(session.getId(), worker.getId(), blocked);
                default -> tasks.lockNextClaimableId(session.getId(), worker.getId(), blocked);
            };
            if (next.isEmpty()) {
                break;
            }
            Task candidate = tasks.lockById(next.get(0)).orElse(null);
            if (candidate == null || (!Task.PENDING.equals(candidate.getStatus()) && !Task.REQUEUED.equals(candidate.getStatus()))) {
                continue;
            }
            String reason = Workloads.ineligible(
                    Workloads.find(candidate.getJob().getKind()),
                    worker.getHardwareConcurrency(),
                    worker.getDeviceMemoryGb(),
                    worker.isGpuAvailable(),
                    readMap(candidate.getJob().getRequirementsJson())
            );
            if (reason != null) {
                blocked.add(candidate.getJob().getId());
                kit.log(session, "task.skipped", worker.getDisplayName() + " is not eligible: " + reason);
                continue;
            }
            task = candidate;
        }
        if (task == null) {
            kit.publish(session.getId(), "workers");
            return new Wire.ClaimView(null);
        }
        Job job = task.getJob();
        TaskAttempt attempt = assign(task, worker, prefs, now);
        if (Job.QUEUED.equals(job.getStatus())) {
            job.setStatus(Job.RUNNING);
        }
        boolean again = task.getAttemptNumber() > 1;
        recordDecision(session, task, worker, mode, decision, why, predictedMs, now);
        kit.log(
                session,
                again ? "task.reassigned" : "task.assigned",
                "strategy=" + mode + "; decision=" + decision + "; " + why
        );
        kit.publish(session.getId(), "tasks");
        log.info("claim session={} task={} ms={}", session.getId(), task.getId().substring(0, 8), (System.nanoTime() - started) / 1_000_000);
        return new Wire.ClaimView(payload(task, attempt, job));
    }

    @Transactional(readOnly = true)
    public List<Wire.WorkItem> history(String workerId, String token) {
        Worker worker = workers.findById(workerId == null ? "" : workerId).orElse(null);
        if (worker == null || !kit.tokenOk(worker.getWorkerTokenHash(), token)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid worker token");
        }
        return attempts.findByWorker_IdOrderByStartedAtDesc(worker.getId(), PageRequest.of(0, 20)).stream()
                .map(attempt -> {
                    Task task = attempt.getTask();
                    Job job = task.getJob();
                    Boolean valid = switch (attempt.getStatus()) {
                        case TaskAttempt.COMPLETED -> Boolean.TRUE;
                        case TaskAttempt.REJECTED -> Boolean.FALSE;
                        default -> null;
                    };
                    String review = task.getResultId() == null ? null : reviews.reviewStatusForResult(task.getResultId());
                    return new Wire.WorkItem(
                            task.getId(),
                            job.getId(),
                            job.getName(),
                            job.getKind(),
                            job.getWorkMode(),
                            attempt.getStatus(),
                            review,
                            task.getStartUnit(),
                            task.getEndUnit(),
                            attempt.getAttemptNumber(),
                            kit.iso(attempt.getStartedAt()),
                            kit.iso(attempt.getFinishedAt()),
                            valid,
                            null
                    );
                })
                .toList();
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.ProgressView progress(String taskId, String workerId, String token, Wire.AttemptRequest request) {
        Worker worker = lockWorker(workerId, token);
        Task task = lockTask(taskId);
        LocalDateTime now = kit.now();
        TaskAttempt attempt = live(task, worker, request.attemptId(), request.leaseToken(), now);
        Settings prefs = kit.settings();
        if (Task.ASSIGNED.equals(task.getStatus())) {
            task.setStatus(Task.RUNNING);
            attempt.setStatus(TaskAttempt.RUNNING);
            kit.log(worker.getSession(), "task.running", "Task " + task.getId().substring(0, 8) + " running on " + worker.getDisplayName());
            kit.publish(worker.getSession().getId(), "tasks");
        }
        task.setLeaseExpiresAt(now.plusNanos(Math.round(prefs.getLeaseS() * 1_000_000_000L)));
        touch(worker, now);
        return new Wire.ProgressView(true, task.getStatus(), kit.iso(task.getLeaseExpiresAt()));
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.ResultView result(String taskId, String workerId, String token, Wire.AttemptRequest request) {
        if (request.elapsedMs() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "elapsed_ms is required");
        }
        boolean humanText = request.text() != null && !request.text().isBlank();
        if (request.value() == null && !humanText) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "value and elapsed_ms are required");
        }
        if (request.value() != null && request.value() > 0xFFFFFFFFL) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "value is outside the unsigned 32-bit range");
        }
        Worker worker = lockWorker(workerId, token);
        Task task = lockTask(taskId);
        // Idempotent ACK: offline/retry after a successful commit must not create another result/submission.
        if (Task.COMPLETED.equals(task.getStatus()) && reviews.hasSubmissionForAttempt(request.attemptId())) {
            TaskAttempt prior = attempts.findById(request.attemptId()).orElse(null);
            if (prior != null
                    && prior.getTask().getId().equals(task.getId())
                    && prior.getWorker().getId().equals(worker.getId())) {
                return new Wire.ResultView(true, task.getStatus(), task.getId(), "");
            }
        }
        LocalDateTime now = kit.now();
        TaskAttempt attempt = live(task, worker, request.attemptId(), request.leaseToken(), now);
        Job job = jobs.lockById(task.getJob().getId()).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "job not found"));
        String payloadText = null;
        boolean valid;
        String reason;
        if ("hash_chain".equals(job.getKind())) {
            long expected = TileMath.hashChain(task.getStartUnit(), task.getEndUnit(), job.getSeed());
            valid = request.value() == expected;
            reason = valid ? "" : "result did not match the hash chain";
        } else if ("sum_squares".equals(job.getKind())) {
            long full = TileMath.sumSquares(task.getStartUnit(), task.getEndUnit());
            if (full != TileMath.sumSquaresClosed(task.getStartUnit(), task.getEndUnit())) {
                throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "sum of squares check disagreed with the closed form");
            }
            valid = request.value() == TileMath.mask32(full);
            reason = valid ? "" : "result did not match the sum of squares";
        } else if ("monte_carlo_pi".equals(job.getKind())) {
            long expected = TileMath.monteCarloHits(task.getStartUnit(), task.getEndUnit(), job.getSeed());
            valid = request.value() != null && request.value() == expected;
            reason = valid ? "" : "result did not match the Monte Carlo hit count";
        } else if ("mandelbrot".equals(job.getKind())) {
            Map<String, Object> params = readMap(job.getParamsJson());
            byte[] raw = decode(request.pixels());
            int cols = integer(params, "cols");
            int rows = integer(params, "rows");
            int width = integer(params, "width");
            int height = integer(params, "height");
            int maxIter = integer(params, "max_iter");
            int zoom = integer(params, "zoom", 1);
            int[] rect = TileMath.tileRect(task.getStartUnit(), cols, rows, width, height);
            valid = false;
            reason = "tile pixels are missing or the wrong size";
            if (raw != null && raw.length == (rect[2] - rect[0]) * (rect[3] - rect[1])) {
                if (TileMath.fold(raw) != request.value()) {
                    reason = "checksum does not match the tile pixels";
                } else if (!TileMath.spotOk(raw, task.getStartUnit(), cols, rows, width, height, maxIter, zoom)) {
                    reason = "sampled pixels do not match the Mandelbrot tile";
                } else {
                    valid = true;
                    reason = "";
                    payloadText = Base64.getEncoder().encodeToString(raw);
                }
            }
        } else if ("render_3d".equals(job.getKind())) {
            Map<String, Object> params = readMap(job.getParamsJson());
            byte[] raw = decode(request.pixels());
            int cols = integer(params, "cols");
            int rows = integer(params, "rows");
            int width = integer(params, "width");
            int height = integer(params, "height");
            int samples = integer(params, "samples", 1);
            String scene = text(params, "scene", "default");
            int[] rect = TileMath.tileRect(task.getStartUnit(), cols, rows, width, height);
            valid = false;
            reason = "render tile pixels are missing or the wrong size";
            if (raw != null && raw.length == (rect[2] - rect[0]) * (rect[3] - rect[1])) {
                if (TileMath.fold(raw) != request.value()) {
                    reason = "checksum does not match the render tile pixels";
                } else if (!RenderMath.spotOk(raw, task.getStartUnit(), cols, rows, width, height, samples, scene)) {
                    reason = "sampled pixels do not match the 3D render tile";
                } else {
                    valid = true;
                    reason = "";
                    payloadText = Base64.getEncoder().encodeToString(raw);
                }
            }
        } else if ("image_processing".equals(job.getKind())) {
            Map<String, Object> params = readMap(job.getParamsJson());
            byte[] raw = decode(request.pixels());
            int cols = integer(params, "cols");
            int rows = integer(params, "rows");
            int width = integer(params, "width");
            int height = integer(params, "height");
            int overlap = integer(params, "overlap", 0);
            String operation = text(params, "operation", "grayscale");
            int[] rect = TileMath.tileRect(task.getStartUnit(), cols, rows, width, height);
            valid = false;
            reason = "image tile pixels are missing or the wrong size";
            if (raw != null && raw.length == (rect[2] - rect[0]) * (rect[3] - rect[1])) {
                if (TileMath.fold(raw) != request.value()) {
                    reason = "checksum does not match the image tile pixels";
                } else {
                    JobAsset asset = assets.requireForJob(job, JobAsset.INPUT_IMAGE);
                    BufferedImage source = assets.loadImage(asset);
                    if (!ImageOps.spotOk(source, raw, rect[0], rect[1], rect[2], rect[3], overlap, operation)) {
                        reason = "sampled pixels do not match the processed image tile";
                    } else {
                        valid = true;
                        reason = "";
                        payloadText = Base64.getEncoder().encodeToString(raw);
                    }
                }
            }
        } else if ("video_processing".equals(job.getKind())) {
            // Server cannot re-decode arbitrary browser codecs without ffmpeg.
            // Validate ownership, frame range, payload size, and self-consistent fold.
            byte[] raw = decode(request.pixels());
            int frames = Math.max(0, task.getEndUnit() - task.getStartUnit());
            valid = false;
            reason = "video segment payload is missing or invalid";
            if (raw != null && raw.length >= frames && frames > 0 && request.value() != null) {
                if (TileMath.fold(raw) != request.value()) {
                    reason = "checksum does not match the submitted video segment pixels";
                } else if (raw.length > 900_000) {
                    reason = "video segment payload is too large";
                } else {
                    valid = true;
                    reason = "";
                    payloadText = Base64.getEncoder().encodeToString(raw);
                }
            }
        } else if ("record_review".equals(job.getKind())) {
            String text = request.text() == null ? "" : request.text().trim();
            valid = !text.isBlank();
            reason = valid ? "" : "reviewed text is required";
            if (valid) {
                payloadText = text.length() > 20_000 ? text.substring(0, 20_000) : text;
                long folded = TileMath.fold(payloadText.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                if (request.value() != null && request.value() != folded) {
                    valid = false;
                    reason = "text checksum does not match the submitted value";
                    payloadText = null;
                } else {
                    // Server folds human text when the client omits value.
                    request = new Wire.AttemptRequest(
                            request.attemptId(),
                            request.leaseToken(),
                            request.fraction(),
                            folded,
                            request.elapsedMs(),
                            request.pixels(),
                            request.text(),
                            request.notes()
                    );
                }
            }
        } else {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, Workloads.find(job.getKind()) == null ? "unsupported job kind" : Workloads.ADAPTER_MISSING);
        }
        long resultValue = request.value() == null ? 0L : request.value();
        TaskResult stored = new TaskResult();
        stored.setId(kit.newId());
        stored.setTask(task);
        stored.setAttempt(attempt);
        stored.setValue(resultValue);
        stored.setElapsedMs(request.elapsedMs());
        stored.setValid(valid);
        stored.setReason(reason);
        stored.setPayload(payloadText);
        stored.setCreatedAt(now);
        results.save(stored);
        attempt.setFinishedAt(now);
        worker.setLastTaskMs(request.elapsedMs());
        touch(worker, now);
        saveTelemetry(copyTelemetry(worker, valid ? "task" : "rejected", now));
        if (valid) {
            attempt.setStatus(TaskAttempt.COMPLETED);
            task.setStatus(Task.COMPLETED);
            task.setCompletedAt(now);
            task.setResultId(stored.getId());
            task.setLeaseToken(null);
            task.setLeaseExpiresAt(null);
            kit.log(job.getSession(), "task.completed", "Task " + task.getId().substring(0, 8) + " completed");
            reviews.recordValidatedResult(
                    task,
                    new ReviewService.TaskAttemptLike(attempt.getId()),
                    worker,
                    job,
                    stored,
                    request.notes()
            );
        } else {
            attempt.setStatus(TaskAttempt.REJECTED);
            task.setStatus(Task.FAILED);
            task.setLeaseToken(null);
            task.setLeaseExpiresAt(null);
            kit.log(
                    job.getSession(),
                    "task.failed",
                    "Task " + task.getId().substring(0, 8) + " rejected a result from " + worker.getDisplayName(),
                    EventLog.WARN
            );
        }
        observe(job, task, worker, request.elapsedMs(), valid, now);
        refresh(job);
        kit.publish(job.getSession().getId(), "all");
        return new Wire.ResultView(valid, task.getStatus(), task.getId(), reason);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void checkpoint(String taskId, String workerId, String token, Wire.CheckpointRequest request) {
        Worker worker = lockWorker(workerId, token);
        Task task = lockTask(taskId);
        LocalDateTime now = kit.now();
        live(task, worker, request.attemptId(), request.leaseToken(), now);
        Job job = task.getJob();
        long expected = expectedCheckpoint(job, task, request.step());
        if (request.sum() != expected) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, checkpointMismatch(job.getKind()));
        }
        TaskCheckpoint previous = checkpoints.findFirstByTask_IdOrderByCreatedAtDesc(task.getId()).orElse(null);
        if (previous != null && request.step() < previous.getStep()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "stale checkpoint cannot overwrite newer progress");
        }
        if (previous != null
                && request.step() == previous.getStep()
                && previous.getSumValue() == expected
                && request.attemptId().equals(previous.getAttemptId())) {
            // Idempotent replay of the same portable state.
            return;
        }
        TaskCheckpoint stored = new TaskCheckpoint();
        stored.setId(kit.newId());
        stored.setTask(task);
        stored.setWorker(worker);
        stored.setWorkload(job.getKind());
        stored.setStep(request.step());
        stored.setSumValue(expected);
        stored.setStateHash(kit.sha256(task.getStartUnit() + ":" + request.step() + ":" + expected));
        stored.setCheckpointVersion(previous == null ? 1 : previous.getCheckpointVersion() + 1);
        stored.setAttemptId(request.attemptId());
        stored.setPreviousId(previous == null ? null : previous.getId());
        stored.setCreatedAt(now);
        checkpoints.save(stored);
        kit.log(
                job.getSession(),
                "checkpoint.saved",
                "Checkpoint v" + stored.getCheckpointVersion() + " saved for task " + task.getId().substring(0, 8)
                        + " at step " + request.step()
        );
    }

    private long expectedCheckpoint(Job job, Task task, int step) {
        if ("sum_squares".equals(job.getKind()) || "hash_chain".equals(job.getKind()) || "monte_carlo_pi".equals(job.getKind())) {
            if (step <= task.getStartUnit() || step > task.getEndUnit()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "checkpoint step is outside the task");
            }
            if ("sum_squares".equals(job.getKind())) {
                return TileMath.sumSquares(task.getStartUnit(), step);
            }
            if ("monte_carlo_pi".equals(job.getKind())) {
                return TileMath.monteCarloHits(task.getStartUnit(), step, job.getSeed());
            }
            return TileMath.hashChain(task.getStartUnit(), step, job.getSeed());
        }
        if ("mandelbrot".equals(job.getKind()) && job.getParamsJson() != null) {
            Map<String, Object> params = readMap(job.getParamsJson());
            int cols = integer(params, "cols");
            int rows = integer(params, "rows");
            int width = integer(params, "width");
            int height = integer(params, "height");
            int maxIter = integer(params, "max_iter");
            int zoom = integer(params, "zoom", 1);
            int[] rect = TileMath.tileRect(task.getStartUnit(), cols, rows, width, height);
            int high = rect[3] - rect[1];
            if (step <= 0 || step > high) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "checkpoint step is outside the task");
            }
            return TileMath.foldTileRows(task.getStartUnit(), cols, rows, width, height, maxIter, zoom, step);
        }
        throw new ResponseStatusException(HttpStatus.CONFLICT, "this workload has no portable checkpoint");
    }

    private static String checkpointMismatch(String kind) {
        if ("hash_chain".equals(kind)) {
            return "checkpoint does not match the hash chain";
        }
        if ("mandelbrot".equals(kind)) {
            return "checkpoint does not match the tile";
        }
        if ("sum_squares".equals(kind)) {
            return "checkpoint does not match the sum of squares";
        }
        if ("monte_carlo_pi".equals(kind)) {
            return "checkpoint does not match the Monte Carlo hits";
        }
        return "this workload has no portable checkpoint";
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.ReleaseView release(String taskId, String workerId, String token, Wire.AttemptRequest request) {
        Worker worker = lockWorker(workerId, token);
        Task task = lockTask(taskId);
        TaskAttempt attempt = attempts.findById(request.attemptId()).orElse(null);
        if (attempt == null
                || !attempt.getTask().getId().equals(task.getId())
                || !attempt.getWorker().getId().equals(worker.getId())
                || !attempt.getLeaseToken().equals(request.leaseToken())
                || !request.leaseToken().equals(task.getLeaseToken())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "stale attempt ignored");
        }
        if (!Task.ASSIGNED.equals(task.getStatus()) && !Task.RUNNING.equals(task.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "task is not held by this attempt");
        }
        LocalDateTime now = kit.now();
        expire(task, now, "worker released the task");
        refresh(task.getJob());
        kit.publish(worker.getSession().getId(), "tasks");
        return new Wire.ReleaseView(true, task.getStatus());
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.TaskView requeue(String taskId, String masterToken) {
        Task task = lockTask(taskId);
        Job job = jobs.lockById(task.getJob().getId()).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "job not found"));
        kit.requireMaster(job.getSession().getId(), masterToken);
        if (Task.COMPLETED.equals(task.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "completed tasks stay completed");
        }
        if (Task.PENDING.equals(task.getStatus()) || Task.REQUEUED.equals(task.getStatus())) {
            return view(task);
        }
        LocalDateTime now = kit.now();
        if (Task.ASSIGNED.equals(task.getStatus()) || Task.RUNNING.equals(task.getStatus())) {
            expire(task, now, "master requeued the task");
        } else if (Task.FAILED.equals(task.getStatus())) {
            task.setStatus(Task.REQUEUED);
            task.setAssignedWorker(null);
            task.setLeaseToken(null);
            task.setLeaseExpiresAt(null);
            task.setStartedAt(null);
            task.setCompletedAt(null);
            task.setResultId(null);
            kit.log(job.getSession(), "task.requeued", "Task " + task.getId().substring(0, 8) + " requeued by the master");
        } else {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "task cannot be requeued");
        }
        refresh(job);
        kit.publish(job.getSession().getId(), "tasks");
        return view(task);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.RecoverView recover(String sessionId, String masterToken) {
        kit.requireMaster(sessionId, masterToken);
        int[] counts = sweep(sessionId);
        return new Wire.RecoverView(counts[0], counts[1]);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.DisconnectView testDisconnect(String sessionId, String masterToken, String workerId) {
        kit.requireMaster(sessionId, masterToken);
        Worker worker = workers.lockById(workerId).orElse(null);
        if (worker == null || !worker.getSession().getId().equals(sessionId) || worker.getLeftAt() != null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "worker not found");
        }
        LocalDateTime now = kit.now();
        worker.setConnected(false);
        releaseWorker(worker, now, "test disconnect");
        kit.log(
                worker.getSession(),
                "worker.disconnected",
                "Test disconnect for " + worker.getDisplayName() + ". This is a test operation, not a hardware failure.",
                EventLog.WARN
        );
        kit.publish(sessionId, "all");
        String status = WorkerService.statusOf(worker);
        kit.closeWorkerSockets(workerId);
        return new Wire.DisconnectView(true, workerId, status);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.ChaosActionView chaosExpireLease(String sessionId, String masterToken, String taskId) {
        kit.requireMaster(sessionId, masterToken);
        Task task = lockTask(taskId);
        if (!task.getJob().getSession().getId().equals(sessionId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "task not found");
        }
        if (!Task.ASSIGNED.equals(task.getStatus()) && !Task.RUNNING.equals(task.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "task has no active lease");
        }
        LocalDateTime now = kit.now();
        expire(task, now, "chaos lease expiration");
        refresh(task.getJob());
        kit.log(task.getJob().getSession(), "chaos.lease_expired", "Chaos lab expired lease for task " + task.getId().substring(0, 8), EventLog.WARN);
        kit.publish(sessionId, "all");
        return new Wire.ChaosActionView(true, "expire_lease", "Lease expired and task requeued", task.getId(), null);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.ChaosActionView chaosSlowWorker(String sessionId, String masterToken, String workerId) {
        kit.requireMaster(sessionId, masterToken);
        Worker worker = workers.lockById(workerId).orElse(null);
        if (worker == null || !worker.getSession().getId().equals(sessionId) || worker.getLeftAt() != null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "worker not found");
        }
        LocalDateTime now = kit.now();
        int shortened = 0;
        for (Task task : tasks.lockLive(worker.getId())) {
            task.setLeaseExpiresAt(now.plusSeconds(2));
            shortened += 1;
        }
        kit.log(
                worker.getSession(),
                "chaos.slow_worker",
                "Chaos lab shortened leases for " + worker.getDisplayName() + " (" + shortened + " tasks). Simulates a slow worker via early lease expiry.",
                EventLog.WARN
        );
        kit.publish(sessionId, "all");
        return new Wire.ChaosActionView(true, "slow_worker", "Shortened " + shortened + " lease(s) to 2s", null, workerId);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.ChaosActionView chaosSpeculate(String sessionId, String masterToken, String taskId) {
        kit.requireMaster(sessionId, masterToken);
        Task task = lockTask(taskId);
        if (!task.getJob().getSession().getId().equals(sessionId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "task not found");
        }
        if (!Task.ASSIGNED.equals(task.getStatus()) && !Task.RUNNING.equals(task.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "task is not in progress");
        }
        Worker previousWorker = task.getAssignedWorker();
        String previous = previousWorker == null ? null : previousWorker.getId();
        LocalDateTime now = kit.now();
        expire(task, now, "speculative reassignment");
        refresh(task.getJob());
        kit.log(
                task.getJob().getSession(),
                "schedule.speculative",
                "Speculative reassignment for task " + task.getId().substring(0, 8)
                        + ". Previous worker " + (previous == null ? "none" : previous.substring(0, 8))
                        + ". First valid committed result wins; late duplicates are rejected.",
                EventLog.WARN
        );
        if (previousWorker != null) {
            recordDecision(
                    task.getJob().getSession(),
                    task,
                    previousWorker,
                    advisor.mode(),
                    "speculative",
                    "Chaos/straggler speculative requeue of unfinished work",
                    null,
                    now
            );
        }
        kit.publish(sessionId, "all");
        return new Wire.ChaosActionView(true, "speculate", "Unfinished work requeued for another worker", task.getId(), previous);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.ChaosActionView chaosInvalidResult(String sessionId, String masterToken, String taskId) {
        kit.requireMaster(sessionId, masterToken);
        Task task = tasks.findById(taskId).orElse(null);
        if (task == null || !task.getJob().getSession().getId().equals(sessionId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "task not found");
        }
        kit.log(
                task.getJob().getSession(),
                "chaos.invalid_result",
                "Chaos lab note: submit a wrong value from a worker lease to observe rejection. Task "
                        + task.getId().substring(0, 8) + " status=" + task.getStatus(),
                EventLog.WARN
        );
        return new Wire.ChaosActionView(
                true,
                "invalid_result",
                "Use an active worker lease and POST an incorrect value; Java will reject it. No forged result was inserted.",
                task.getId(),
                null
        );
    }

    @Transactional
    public Wire.BenchmarkTrialView saveBenchmarkTrial(String sessionId, String masterToken, Wire.BenchmarkTrialRequest request) {
        Session session = kit.requireMaster(sessionId, masterToken);
        BenchmarkTrial row = new BenchmarkTrial();
        row.setId(kit.newId());
        row.setSession(session);
        row.setJobId(request.jobId());
        row.setMode(Schedule.normalize(request.mode()));
        row.setWorkload(request.workload());
        row.setWorkerCount(request.workerCount());
        row.setTaskCount(request.taskCount());
        row.setCompletedTasks(request.completedTasks());
        row.setFailedTasks(request.failedTasks());
        row.setStragglerEvents(request.stragglerEvents());
        row.setWallMs(request.wallMs());
        row.setMedianTaskMs(request.medianTaskMs());
        row.setAverageTaskMs(request.averageTaskMs());
        row.setSingleDeviceBaselineMs(request.singleDeviceBaselineMs());
        row.setNote(request.note() == null ? "" : request.note());
        row.setCreatedAt(kit.now());
        trials.save(row);
        kit.log(session, "benchmark.trial", "Recorded " + row.getMode() + " trial for " + row.getWorkload());
        return trialView(row);
    }

    @Transactional(readOnly = true)
    public List<Wire.BenchmarkTrialView> listBenchmarkTrials(String sessionId, String masterToken) {
        kit.requireMaster(sessionId, masterToken);
        return trials.findBySession_IdOrderByCreatedAtDesc(sessionId).stream().map(this::trialView).toList();
    }

    private Wire.BenchmarkTrialView trialView(BenchmarkTrial row) {
        return new Wire.BenchmarkTrialView(
                row.getId(),
                row.getMode(),
                row.getWorkload(),
                row.getJobId(),
                row.getWorkerCount(),
                row.getTaskCount(),
                row.getCompletedTasks(),
                row.getFailedTasks(),
                row.getStragglerEvents(),
                row.getWallMs(),
                row.getMedianTaskMs(),
                row.getAverageTaskMs(),
                row.getSingleDeviceBaselineMs(),
                row.getNote(),
                kit.iso(row.getCreatedAt())
        );
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public int[] sweep() {
        return sweep(null);
    }

    private int[] sweep(String reportSessionId) {
        Settings prefs = kit.settings();
        LocalDateTime now = kit.now();
        double interval = Math.max(prefs.getHeartbeatIntervalS(), 0.001);
        int offline = 0;
        List<String> changed = new ArrayList<>();
        List<Worker> open = workers.findByLeftAtIsNull().stream().sorted(Comparator.comparing(Worker::getId)).toList();
        for (Worker listed : open) {
            Worker worker = workers.lockById(listed.getId()).orElse(null);
            if (worker == null || worker.getLeftAt() != null) {
                continue;
            }
            double gap = java.time.Duration.between(worker.getLastSeenAt(), now).toMillis() / 1000.0;
            int missed = (int) Math.floor(gap / interval);
            String sessionId = worker.getSession().getId();
            if (worker.isConnected() && gap > prefs.getHeartbeatTimeoutS()) {
                worker.setConnected(false);
                worker.setMissedHeartbeats(missed);
                kit.log(
                        worker.getSession(),
                        "worker.offline",
                        "Worker disconnected: " + worker.getDisplayName() + " missed the heartbeat timeout",
                        EventLog.WARN
                );
                changed.add(sessionId);
                if (reportSessionId == null || reportSessionId.equals(sessionId)) {
                    offline++;
                }
            } else if (worker.getMissedHeartbeats() != missed) {
                worker.setMissedHeartbeats(missed);
            }
        }
        int requeued = 0;
        for (Task task : tasks.lockExpired(now)) {
            if (task.getLeaseExpiresAt() == null || !task.getLeaseExpiresAt().isBefore(now)) {
                continue;
            }
            expire(task, now, "lease expired");
            Job job = task.getJob();
            refresh(job);
            String sessionId = job.getSession().getId();
            changed.add(sessionId);
            if (reportSessionId == null || reportSessionId.equals(sessionId)) {
                requeued++;
            }
        }
        for (String sessionId : changed.stream().distinct().toList()) {
            kit.publish(sessionId, "all");
        }
        return new int[] {offline, requeued};
    }

    public void releaseWorker(Worker worker, LocalDateTime now, String reason) {
        for (Task task : tasks.lockLive(worker.getId())) {
            expire(task, now, reason);
            refresh(task.getJob());
        }
    }

    private TaskAttempt assign(Task task, Worker worker, Settings prefs, LocalDateTime now) {
        task.setAttemptNumber(task.getAttemptNumber() + 1);
        String lease = kit.newToken(18);
        TaskAttempt attempt = new TaskAttempt();
        attempt.setId(kit.newId());
        attempt.setTask(task);
        attempt.setWorker(worker);
        attempt.setAttemptNumber(task.getAttemptNumber());
        attempt.setLeaseToken(lease);
        attempt.setStatus(TaskAttempt.ASSIGNED);
        attempt.setStartedAt(now);
        attempts.save(attempt);
        task.setStatus(Task.ASSIGNED);
        task.setAssignedWorker(worker);
        task.setLeaseToken(lease);
        task.setLeaseExpiresAt(now.plusNanos(Math.round(prefs.getLeaseS() * 1_000_000_000L)));
        task.setStartedAt(now);
        task.setCompletedAt(null);
        task.setResultId(null);
        return attempt;
    }

    private TaskAttempt live(Task task, Worker worker, String attemptId, String leaseToken, LocalDateTime now) {
        TaskAttempt attempt = attempts.findById(attemptId).orElse(null);
        if (attempt == null
                || !attempt.getTask().getId().equals(task.getId())
                || !attempt.getWorker().getId().equals(worker.getId())
                || !attempt.getLeaseToken().equals(leaseToken)
                || !leaseToken.equals(task.getLeaseToken())
                || attempt.getAttemptNumber() != task.getAttemptNumber()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "stale attempt ignored");
        }
        if (!Task.ASSIGNED.equals(task.getStatus()) && !Task.RUNNING.equals(task.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "task is not open for this attempt");
        }
        if (task.getLeaseExpiresAt() == null || task.getLeaseExpiresAt().isBefore(now)) {
            expire(task, now, "lease expired");
            refresh(task.getJob());
            kit.publish(worker.getSession().getId(), "tasks");
            throw new ResponseStatusException(HttpStatus.CONFLICT, "lease expired; task requeued");
        }
        return attempt;
    }

    private void expire(Task task, LocalDateTime now, String reason) {
        TaskAttempt attempt = attempts.findByTask_IdAndAttemptNumber(task.getId(), task.getAttemptNumber()).orElse(null);
        if (attempt != null && (TaskAttempt.ASSIGNED.equals(attempt.getStatus()) || TaskAttempt.RUNNING.equals(attempt.getStatus()))) {
            attempt.setStatus(TaskAttempt.EXPIRED);
            attempt.setFinishedAt(now);
        }
        boolean limited = task.getAttemptNumber() >= CoordinatorKit.MAX_ATTEMPTS;
        task.setStatus(limited ? Task.FAILED : Task.REQUEUED);
        task.setAssignedWorker(null);
        task.setLeaseToken(null);
        task.setLeaseExpiresAt(null);
        task.setStartedAt(null);
        Session session = task.getJob().getSession();
        String prefix = "Task " + task.getId().substring(0, 8);
        if (reason.contains("lease expired")) {
            kit.log(session, "lease.expired", "Lease expired for task " + task.getId().substring(0, 8), EventLog.WARN);
        }
        if (limited) {
            kit.log(session, "task.failed", prefix + " reached the retry limit (" + reason + ")", EventLog.WARN);
        } else {
            kit.log(session, "task.requeued", prefix + " requeued (" + reason + ")", EventLog.WARN);
        }
    }

    private void refresh(Job job) {
        Job locked = jobs.lockById(job.getId()).orElse(job);
        List<Task> rows = tasks.findByJob_IdOrderByStartUnitAsc(locked.getId());
        if (rows.isEmpty()) {
            return;
        }
        boolean allCompleted = rows.stream().allMatch(task -> Task.COMPLETED.equals(task.getStatus()));
        String previous = locked.getStatus();
        if (allCompleted) {
            if ("mandelbrot".equals(locked.getKind())
                    || "render_3d".equals(locked.getKind())
                    || "image_processing".equals(locked.getKind())) {
                Map<String, Object> params = readMap(locked.getParamsJson());
                for (Task task : rows) {
                    TaskResult result = task.getResultId() == null ? null : results.findById(task.getResultId()).orElse(null);
                    if (result == null || !result.isValid() || result.getPayload() == null) {
                        throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "completed task is missing a valid result");
                    }
                }
                Map<String, Object> assembled = new LinkedHashMap<>();
                assembled.put("kind", locked.getKind());
                assembled.put("width", integer(params, "width"));
                assembled.put("height", integer(params, "height"));
                if ("mandelbrot".equals(locked.getKind())) {
                    assembled.put("max_iter", integer(params, "max_iter"));
                    assembled.put("zoom", integer(params, "zoom", 1));
                }
                if ("render_3d".equals(locked.getKind())) {
                    assembled.put("samples", integer(params, "samples", 1));
                    assembled.put("scene", text(params, "scene", "default"));
                }
                if ("image_processing".equals(locked.getKind())) {
                    assembled.put("operation", text(params, "operation", "grayscale"));
                    assembled.put("asset_id", text(params, "asset_id", ""));
                }
                assembled.put("cols", integer(params, "cols"));
                assembled.put("rows", integer(params, "rows"));
                locked.setAssembledJson(write(assembled));
            } else {
                List<Map<String, Object>> chunks = new ArrayList<>();
                for (Task task : rows) {
                    TaskResult result = task.getResultId() == null ? null : results.findById(task.getResultId()).orElse(null);
                    if (result == null || !result.isValid()) {
                        throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "completed task is missing a valid result");
                    }
                    Map<String, Object> chunk = new LinkedHashMap<>();
                    chunk.put("start", task.getStartUnit());
                    chunk.put("end", task.getEndUnit());
                    if ("sum_squares".equals(locked.getKind())
                            && result.getValue() != TileMath.mask32(TileMath.sumSquares(task.getStartUnit(), task.getEndUnit()))) {
                        throw new ResponseStatusException(HttpStatus.CONFLICT, "completed sum of squares no longer matches");
                    }
                    if ("monte_carlo_pi".equals(locked.getKind())
                            && result.getValue() != TileMath.monteCarloHits(task.getStartUnit(), task.getEndUnit(), locked.getSeed())) {
                        throw new ResponseStatusException(HttpStatus.CONFLICT, "completed Monte Carlo hits no longer match");
                    }
                    chunk.put("value", result.getValue());
                    chunks.add(chunk);
                }
                if ("monte_carlo_pi".equals(locked.getKind())) {
                    long hits = 0;
                    long samples = 0;
                    for (Map<String, Object> chunk : chunks) {
                        hits += ((Number) chunk.get("value")).longValue();
                        samples += ((Number) chunk.get("end")).longValue() - ((Number) chunk.get("start")).longValue();
                    }
                    double pi = samples == 0 ? 0 : 4.0 * hits / samples;
                    locked.setAssembledJson(write(Map.of(
                            "kind", "monte_carlo_pi",
                            "chunks", chunks,
                            "hits", hits,
                            "samples", samples,
                            "pi_estimate", pi
                    )));
                } else if ("video_processing".equals(locked.getKind())) {
                    Map<String, Object> params = readMap(locked.getParamsJson());
                    List<Map<String, Object>> segments = new ArrayList<>();
                    for (Task task : rows) {
                        TaskResult result = task.getResultId() == null ? null : results.findById(task.getResultId()).orElse(null);
                        Map<String, Object> segment = new LinkedHashMap<>();
                        segment.put("start", task.getStartUnit());
                        segment.put("end", task.getEndUnit());
                        segment.put("value", result == null ? 0 : result.getValue());
                        segment.put("worker_id", task.getAssignedWorker() == null ? null : task.getAssignedWorker().getId());
                        segment.put("pixels", result == null ? null : result.getPayload());
                        segments.add(segment);
                    }
                    Map<String, Object> assembled = new LinkedHashMap<>();
                    assembled.put("kind", "video_processing");
                    assembled.put("operation", text(params, "operation", "grayscale"));
                    assembled.put("asset_id", text(params, "asset_id", ""));
                    assembled.put("frame_count", integer(params, "frame_count", locked.getTotalUnits()));
                    assembled.put("fps", params == null || !(params.get("fps") instanceof Number) ? 2.0 : ((Number) params.get("fps")).doubleValue());
                    assembled.put("target_width", integer(params, "target_width", 320));
                    assembled.put("target_height", integer(params, "target_height", 180));
                    assembled.put("segments", segments);
                    assembled.put("validation", "structure_and_checksum");
                    assembled.put("validation_note", "Pixels were folded and ownership-checked. The coordinator does not re-decode the source video codec.");
                    locked.setAssembledJson(write(assembled));
                } else {
                    locked.setAssembledJson(write(Map.of("kind", locked.getKind(), "chunks", chunks)));
                }
            }
            locked.setStatus(Job.COMPLETED);
            if (locked.getCompletedAt() == null) {
                locked.setCompletedAt(kit.now());
            }
            if (!Job.COMPLETED.equals(previous)) {
                kit.log(locked.getSession(), "job.completed", "Job " + locked.getName() + " completed");
            }
            return;
        }
        locked.setCompletedAt(null);
        locked.setAssembledJson(null);
        boolean anyFailed = rows.stream().anyMatch(task -> Task.FAILED.equals(task.getStatus()));
        boolean allTerminal = rows.stream().allMatch(task -> Task.COMPLETED.equals(task.getStatus()) || Task.FAILED.equals(task.getStatus()));
        if (anyFailed && allTerminal) {
            locked.setStatus(Job.NEEDS_ATTENTION);
        } else if (rows.stream().anyMatch(task -> !Task.PENDING.equals(task.getStatus()))) {
            locked.setStatus(Job.RUNNING);
        } else {
            locked.setStatus(Job.QUEUED);
        }
    }

    private Wire.TaskView view(Task task) {
        List<TaskAttempt> rows = attempts.findByTask_IdInOrderByAttemptNumberAsc(List.of(task.getId()));
        List<String> attemptIds = rows.stream().map(TaskAttempt::getId).toList();
        Map<String, TaskResult> byAttempt = new LinkedHashMap<>();
        if (!attemptIds.isEmpty()) {
            for (TaskResult result : results.findByAttempt_IdIn(attemptIds)) {
                byAttempt.putIfAbsent(result.getAttempt().getId(), result);
            }
        }
        List<Wire.AttemptView> attemptViews = new ArrayList<>();
        for (TaskAttempt attempt : rows) {
            TaskResult result = byAttempt.get(attempt.getId());
            attemptViews.add(new Wire.AttemptView(
                    attempt.getId(),
                    attempt.getWorker().getId(),
                    attempt.getAttemptNumber(),
                    attempt.getStatus(),
                    kit.iso(attempt.getStartedAt()),
                    kit.iso(attempt.getFinishedAt()),
                    result == null ? null : result.isValid(),
                    result == null ? null : result.getValue(),
                    result == null ? null : result.getElapsedMs(),
                    result == null ? null : result.getReason()
            ));
        }
        SavedCheckpoint saved = checkpoint(task, task.getJob());
        return new Wire.TaskView(
                task.getId(),
                task.getJob().getId(),
                task.getStatus(),
                task.getAssignedWorker() == null ? null : task.getAssignedWorker().getId(),
                task.getAttemptNumber(),
                kit.iso(task.getLeaseExpiresAt()),
                task.getStartUnit(),
                task.getEndUnit(),
                kit.iso(task.getCreatedAt()),
                kit.iso(task.getStartedAt()),
                kit.iso(task.getCompletedAt()),
                task.getResultId(),
                attemptViews,
                saved.step(),
                saved.sum()
        );
    }

    private SavedCheckpoint checkpoint(Task task, Job job) {
        if (!"sum_squares".equals(job.getKind())
                && !"hash_chain".equals(job.getKind())
                && !"monte_carlo_pi".equals(job.getKind())) {
            return SavedCheckpoint.NONE;
        }
        TaskCheckpoint saved = checkpoints.findFirstByTask_IdOrderByCreatedAtDesc(task.getId()).orElse(null);
        if (saved == null || !saved.getWorkload().equals(job.getKind())) {
            return SavedCheckpoint.NONE;
        }
        try {
            long expected = expectedCheckpoint(job, task, saved.getStep());
            String hash = kit.sha256(task.getStartUnit() + ":" + saved.getStep() + ":" + expected);
            if (saved.getSumValue() == expected && hash.equals(saved.getStateHash())) {
                return new SavedCheckpoint(saved.getStep(), saved.getSumValue());
            }
        } catch (IllegalArgumentException | ResponseStatusException ignored) {
            return SavedCheckpoint.NONE;
        }
        return SavedCheckpoint.NONE;
    }

    private record SavedCheckpoint(Integer step, Long sum) {
        private static final SavedCheckpoint NONE = new SavedCheckpoint(null, null);
    }

    private Wire.ClaimedTask payload(Task task, TaskAttempt attempt, Job job) {
        Integer width = null;
        Integer height = null;
        Integer maxIter = null;
        Integer cols = null;
        Integer rows = null;
        Integer zoom = null;
        Integer tile = null;
        Integer x0 = null;
        Integer y0 = null;
        Integer x1 = null;
        Integer y1 = null;
        String operation = null;
        String assetId = null;
        Integer overlap = null;
        Integer samples = null;
        String scene = null;
        Double fps = null;
        SavedCheckpoint saved = checkpoint(task, job);
        Integer checkpointStep = saved.step();
        Long checkpointSum = saved.sum();
        Map<String, Object> params = job.getParamsJson() == null ? null : readMap(job.getParamsJson());
        if (("mandelbrot".equals(job.getKind())
                || "render_3d".equals(job.getKind())
                || "image_processing".equals(job.getKind()))
                && params != null) {
            cols = integer(params, "cols");
            rows = integer(params, "rows");
            width = integer(params, "width");
            height = integer(params, "height");
            int[] rect = TileMath.tileRect(task.getStartUnit(), cols, rows, width, height);
            tile = task.getStartUnit();
            x0 = rect[0];
            y0 = rect[1];
            x1 = rect[2];
            y1 = rect[3];
            if ("mandelbrot".equals(job.getKind())) {
                maxIter = integer(params, "max_iter");
                zoom = integer(params, "zoom", 1);
            }
            if ("render_3d".equals(job.getKind())) {
                samples = integer(params, "samples", 1);
                scene = text(params, "scene", "default");
            }
            if ("image_processing".equals(job.getKind())) {
                operation = text(params, "operation", "grayscale");
                assetId = text(params, "asset_id", null);
                overlap = integer(params, "overlap", 0);
            }
        }
        if ("video_processing".equals(job.getKind()) && params != null) {
            operation = text(params, "operation", "grayscale");
            assetId = text(params, "asset_id", null);
            width = integer(params, "target_width", 320);
            height = integer(params, "target_height", 180);
            Object fpsValue = params.get("fps");
            fps = fpsValue instanceof Number number ? number.doubleValue() : 2.0;
        }
        String inputText = null;
        if ("record_review".equals(job.getKind())) {
            Object records = params == null ? null : params.get("records");
            if (records instanceof List<?> list && task.getStartUnit() >= 0 && task.getStartUnit() < list.size()) {
                Object item = list.get(task.getStartUnit());
                inputText = item == null ? "" : String.valueOf(item);
            }
        }
        return new Wire.ClaimedTask(
                task.getId(),
                job.getId(),
                attempt.getId(),
                attempt.getAttemptNumber(),
                attempt.getLeaseToken(),
                kit.iso(task.getLeaseExpiresAt()),
                job.getKind(),
                task.getStartUnit(),
                task.getEndUnit(),
                job.getSeed(),
                width,
                height,
                maxIter,
                cols,
                rows,
                zoom,
                tile,
                x0,
                y0,
                x1,
                y1,
                checkpointStep,
                checkpointSum,
                job.getWorkMode(),
                inputText,
                operation,
                assetId,
                overlap,
                samples,
                scene,
                fps
        );
    }

    private void observe(Job job, Task task, Worker worker, double elapsedMs, boolean success, LocalDateTime now) {
        ScheduleObservation row = new ScheduleObservation();
        row.setId(kit.newId());
        row.setSession(job.getSession());
        row.setTaskId(task.getId());
        row.setWorkerId(worker.getId());
        row.setKind(job.getKind());
        row.setUnits(Math.max(0, task.getEndUnit() - task.getStartUnit()));
        row.setElapsedMs(elapsedMs);
        row.setBenchmarkMs(worker.getBenchmarkMs());
        row.setSuccess(success);
        row.setCreatedAt(now);
        observations.save(row);
        markStraggler(job.getSession(), task, worker, elapsedMs);
    }

    private void markStraggler(Session session, Task task, Worker worker, double elapsedMs) {
        List<ScheduleDecision> recent = decisions.findBySession_IdOrderByCreatedAtDesc(session.getId());
        for (ScheduleDecision decision : recent) {
            if (!task.getId().equals(decision.getTaskId()) || !worker.getId().equals(decision.getWorkerId())) {
                continue;
            }
            if (decision.getPredictedMs() != null && decision.getPredictedMs() > 0 && elapsedMs > decision.getPredictedMs() * 2.5) {
                kit.log(
                        session,
                        "schedule.straggler",
                        "Task " + task.getId().substring(0, 8) + " took " + Math.round(elapsedMs)
                                + " ms versus predicted " + Math.round(decision.getPredictedMs()) + " ms"
                );
            }
            break;
        }
    }

    private void recordDecision(
            Session session,
            Task task,
            Worker worker,
            String mode,
            String decision,
            String reason,
            Double predictedMs,
            LocalDateTime now
    ) {
        ScheduleDecision row = new ScheduleDecision();
        row.setId(kit.newId());
        row.setSession(session);
        row.setTaskId(task.getId());
        row.setWorkerId(worker.getId());
        row.setMode(mode);
        row.setDecision(decision);
        row.setReason(reason == null ? "" : reason.substring(0, Math.min(500, reason.length())));
        row.setPredictedMs(predictedMs);
        row.setCreatedAt(now);
        decisions.save(row);
    }

    private List<Map<String, Object>> measuredHistory(String sessionId, String kind) {
        List<Map<String, Object>> history = new ArrayList<>();
        for (ScheduleObservation row : observations.findBySession_IdOrderByCreatedAtAsc(sessionId)) {
            if (kind != null && !kind.equals(row.getKind())) {
                continue;
            }
            if (!row.isSuccess()) {
                continue;
            }
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("worker_id", row.getWorkerId());
            item.put("kind", row.getKind());
            item.put("complexity", row.getUnits());
            item.put("elapsed_ms", row.getElapsedMs());
            history.add(item);
            if (history.size() >= 64) {
                break;
            }
        }
        return history;
    }

    @Transactional(readOnly = true)
    public List<Wire.ScheduleDecisionView> decisionHistory(String sessionId, String masterToken) {
        kit.requireMaster(sessionId, masterToken);
        return decisions.findBySession_IdOrderByCreatedAtDesc(sessionId).stream()
                .limit(100)
                .map(row -> new Wire.ScheduleDecisionView(
                        row.getId(),
                        row.getTaskId(),
                        row.getWorkerId(),
                        row.getMode(),
                        row.getDecision(),
                        row.getReason(),
                        row.getPredictedMs(),
                        kit.iso(row.getCreatedAt())
                ))
                .toList();
    }

    @Transactional(readOnly = true)
    public Map<String, Object> trainMeasured(String sessionId, String masterToken) {
        kit.requireMaster(sessionId, masterToken);
        List<ScheduleObservation> rows = observations.findBySession_IdOrderByCreatedAtAsc(sessionId);
        if (rows.size() < 24) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "need at least 24 measured task durations");
        }
        List<Map<String, Object>> payload = new ArrayList<>();
        for (ScheduleObservation row : rows) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("elapsed_ms", row.getElapsedMs());
            item.put("complexity", row.getUnits());
            item.put("benchmark_ms", row.getBenchmarkMs());
            item.put("inflight", 0);
            item.put("missed_heartbeats", 0);
            item.put("became_unavailable", !row.isSuccess());
            payload.add(item);
        }
        try {
            return json.readValue(advisor.trainMeasured(payload), MAP);
        } catch (ResponseStatusException exception) {
            throw exception;
        } catch (Exception exception) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "prediction service rejected training");
        }
    }

    private Worker lockWorker(String workerId, String token) {
        Worker worker = workers.lockById(workerId == null ? "" : workerId).orElse(null);
        if (worker == null || !kit.tokenOk(worker.getWorkerTokenHash(), token)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid worker token");
        }
        if (worker.getLeftAt() != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "worker has left the session");
        }
        return worker;
    }

    private Task lockTask(String taskId) {
        return tasks.lockById(taskId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "task not found"));
    }

    private static boolean touch(Worker worker, LocalDateTime now) {
        boolean reconnected = !worker.isConnected();
        worker.setLastSeenAt(now);
        worker.setMissedHeartbeats(0);
        worker.setConnected(true);
        return reconnected;
    }

    private WorkerTelemetry copyTelemetry(Worker worker, String note, LocalDateTime now) {
        WorkerTelemetry row = new WorkerTelemetry();
        row.setWorker(worker);
        row.setHardwareConcurrency(worker.getHardwareConcurrency());
        row.setDeviceMemoryGb(worker.getDeviceMemoryGb());
        row.setBenchmarkMs(worker.getBenchmarkMs());
        row.setLastTaskMs(worker.getLastTaskMs());
        row.setUserAgent(worker.getUserAgent());
        row.setBrowser(worker.getBrowser());
        row.setDeviceType(worker.getDeviceType());
        row.setNote(note);
        row.setRecordedAt(now);
        return row;
    }

    private static byte[] decode(String text) {
        if (text == null || text.isBlank()) {
            return null;
        }
        try {
            return Base64.getDecoder().decode(text);
        } catch (IllegalArgumentException exception) {
            return null;
        }
    }

    private Map<String, Object> readMap(String value) {
        try {
            return json.readValue(value, MAP);
        } catch (Exception exception) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Unexpected error");
        }
    }

    private String write(Object value) {
        try {
            return json.writeValueAsString(value);
        } catch (Exception exception) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Unexpected error");
        }
    }

    private static int integer(Map<String, Object> params, String key) {
        return integer(params, key, null);
    }

    private static int integer(Map<String, Object> params, String key, Integer fallback) {
        Object value = params == null ? null : params.get(key);
        if (value instanceof Number number) {
            return number.intValue();
        }
        if (fallback != null) {
            return fallback;
        }
        throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Unexpected error");
    }

    private static String text(Map<String, Object> params, String key, String fallback) {
        Object value = params == null ? null : params.get(key);
        if (value == null) {
            return fallback;
        }
        String text = String.valueOf(value).trim();
        return text.isEmpty() ? fallback : text;
    }
}
