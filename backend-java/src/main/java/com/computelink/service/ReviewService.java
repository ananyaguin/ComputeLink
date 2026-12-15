package com.computelink.service;

import com.computelink.domain.Job;
import com.computelink.domain.Notification;
import com.computelink.domain.ReviewAction;
import com.computelink.domain.SessionMember;
import com.computelink.domain.Submission;
import com.computelink.domain.Task;
import com.computelink.domain.TaskCheckpoint;
import com.computelink.domain.TaskResult;
import com.computelink.domain.User;
import com.computelink.domain.Worker;
import com.computelink.dto.Wire;
import com.computelink.repository.JobRepository;
import com.computelink.repository.NotificationRepository;
import com.computelink.repository.ProjectRepository;
import com.computelink.repository.ReviewActionRepository;
import com.computelink.repository.SessionMemberRepository;
import com.computelink.repository.SubmissionRepository;
import com.computelink.repository.TaskCheckpointRepository;
import com.computelink.repository.TaskRepository;
import com.computelink.repository.TaskResultRepository;
import com.computelink.repository.WorkerRepository;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ReviewService {

    private final CoordinatorKit kit;
    private final AccountService accounts;
    private final SubmissionRepository submissions;
    private final ReviewActionRepository actions;
    private final NotificationRepository notifications;
    private final JobRepository jobs;
    private final WorkerRepository workers;
    private final TaskResultRepository results;
    private final SessionMemberRepository members;
    private final TaskRepository tasks;
    private final ProjectRepository projects;
    private final ProjectImportService projectImports;
    private final TaskCheckpointRepository checkpoints;

    public ReviewService(
            CoordinatorKit kit,
            AccountService accounts,
            SubmissionRepository submissions,
            ReviewActionRepository actions,
            NotificationRepository notifications,
            JobRepository jobs,
            WorkerRepository workers,
            TaskResultRepository results,
            SessionMemberRepository members,
            TaskRepository tasks,
            ProjectRepository projects,
            ProjectImportService projectImports,
            TaskCheckpointRepository checkpoints
    ) {
        this.kit = kit;
        this.accounts = accounts;
        this.submissions = submissions;
        this.actions = actions;
        this.notifications = notifications;
        this.jobs = jobs;
        this.workers = workers;
        this.results = results;
        this.members = members;
        this.tasks = tasks;
        this.projects = projects;
        this.projectImports = projectImports;
        this.checkpoints = checkpoints;
    }

    @Transactional
    public void recordValidatedResult(Task task, TaskAttemptLike attempt, Worker worker, Job job, TaskResult stored, String notes) {
        if (!stored.isValid()) {
            return;
        }
        // Idempotent: same attempt/result must not create another review queue row.
        if (submissions.findByAttemptId(attempt.id()).isPresent()
                || submissions.findByResultId(stored.getId()).isPresent()) {
            return;
        }
        LocalDateTime now = kit.now();
        Submission row = new Submission();
        row.setId(kit.newId());
        row.setSessionId(job.getSession().getId());
        row.setJobId(job.getId());
        row.setTaskId(task.getId());
        row.setAttemptId(attempt.id());
        row.setResultId(stored.getId());
        row.setWorkerId(worker.getId());
        row.setWorkMode(job.getWorkMode() == null ? "automatic" : job.getWorkMode());
        row.setReviewStatus(Submission.AWAITING);
        row.setValidationValid(true);
        row.setValidationReason(stored.getReason() == null ? "" : stored.getReason());
        row.setContributorNotes(notes == null ? "" : notes.trim());
        row.setCreatedAt(now);
        row.setUpdatedAt(now);
        submissions.save(row);
        projectImports.markAwaitingReview(job, task, stored.getId(), row.getId(), stored.getValue(), stored.getReason());
        writeAction(row.getId(), null, "submitted", "Contributor submitted a validated result.");
        notifyOwners(job.getSession().getId(), "submission.awaiting", "Submission awaiting review",
                worker.getDisplayName() + " submitted task " + task.getId() + " for " + job.getName());
        notifyWorkerUser(worker, job.getSession().getId(), "work.submitted", "Work submitted",
                "Your result for " + job.getName() + " is awaiting owner review.");
        kit.publish(job.getSession().getId(), "all");
    }

    @Transactional(readOnly = true)
    public boolean hasSubmissionForAttempt(String attemptId) {
        return attemptId != null && !attemptId.isBlank() && submissions.findByAttemptId(attemptId).isPresent();
    }

    @Transactional(readOnly = true)
    public List<Wire.SubmissionView> list(String sessionId, String masterToken, String status) {
        kit.requireMaster(sessionId, masterToken);
        List<Submission> rows = status == null || status.isBlank() || "all".equalsIgnoreCase(status)
                ? submissions.findBySessionIdOrderByCreatedAtDesc(sessionId)
                : submissions.findBySessionIdAndReviewStatusOrderByCreatedAtDesc(sessionId, status);
        return rows.stream().map(this::view).toList();
    }

    @Transactional(readOnly = true)
    public Wire.SubmissionView get(String submissionId, String masterToken) {
        Submission row = submissions.findById(submissionId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "submission not found"));
        kit.requireMaster(row.getSessionId(), masterToken);
        return view(row);
    }

    @Transactional(readOnly = true)
    public List<Wire.SubmissionView> mine(String workerId, String workerToken) {
        Worker worker = workers.findById(workerId == null ? "" : workerId).orElse(null);
        if (worker == null || !kit.tokenOk(worker.getWorkerTokenHash(), workerToken)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid worker token");
        }
        return submissions.findByWorkerIdOrderByCreatedAtDesc(worker.getId()).stream().map(this::view).toList();
    }

    @Transactional
    public Wire.SubmissionView review(String submissionId, String masterToken, String userToken, Wire.ReviewRequest request) {
        Submission row = submissions.findById(submissionId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "submission not found"));
        kit.requireMaster(row.getSessionId(), masterToken);
        User owner = userToken == null || userToken.isBlank() ? null : accounts.requireUser(userToken);
        String action = request.action() == null ? "" : request.action().trim().toLowerCase(Locale.ROOT);
        String note = request.note() == null ? "" : request.note().trim();
        LocalDateTime now = kit.now();
        switch (action) {
            case "approve" -> {
                if (!Submission.AWAITING.equals(row.getReviewStatus()) && !Submission.REVISION.equals(row.getReviewStatus())) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "This submission cannot be approved in its current state.");
                }
                row.setReviewStatus(Submission.APPROVED);
                row.setOwnerNotes(note);
                row.setReviewedAt(now);
                row.setReviewedBy(owner == null ? null : owner.getId());
                projectImports.markOwnerVerified(row.getId());
            }
            case "request_revision" -> {
                if (note.isBlank()) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Revision feedback is required.");
                }
                if (!Submission.AWAITING.equals(row.getReviewStatus()) && !Submission.APPROVED.equals(row.getReviewStatus())) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "This submission cannot request revisions now.");
                }
                row.setReviewStatus(Submission.REVISION);
                row.setOwnerNotes(note);
                row.setReviewedAt(now);
                row.setReviewedBy(owner == null ? null : owner.getId());
            }
            case "reject" -> {
                if (note.isBlank()) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A rejection reason is required.");
                }
                row.setReviewStatus(Submission.REJECTED);
                row.setOwnerNotes(note);
                row.setReviewedAt(now);
                row.setReviewedBy(owner == null ? null : owner.getId());
                projectImports.markRejected(row.getId());
            }
            case "reopen" -> {
                if (!Submission.APPROVED.equals(row.getReviewStatus())) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "Only an approved submission can be reopened.");
                }
                if (note.isBlank()) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A reopen reason is required.");
                }
                row.setReviewStatus(Submission.AWAITING);
                row.setOwnerNotes(note);
                row.setReviewedAt(now);
                row.setReviewedBy(owner == null ? null : owner.getId());
            }
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "unsupported review action");
        }
        row.setUpdatedAt(now);
        submissions.save(row);
        writeAction(row.getId(), owner == null ? null : owner.getId(), action, note);
        Worker worker = workers.findById(row.getWorkerId()).orElse(null);
        Job job = jobs.findById(row.getJobId()).orElse(null);
        String jobName = job == null ? "job" : job.getName();
        if (worker != null) {
            String title = switch (action) {
                case "approve" -> "Result approved";
                case "reject" -> "Result rejected";
                case "request_revision" -> "Changes requested";
                case "reopen" -> "Approval reopened";
                default -> "Review updated";
            };
            notifyWorkerUser(worker, row.getSessionId(), "review." + action, title, note.isBlank() ? title + " for " + jobName : note);
        }
        kit.log(kit.requireSession(row.getSessionId()), "review." + action, "Submission " + row.getId().substring(0, 8) + " " + action);
        kit.publish(row.getSessionId(), "all");
        return view(row);
    }

    @Transactional(readOnly = true)
    public Wire.OwnerSummary ownerSummary(String sessionId, String masterToken) {
        kit.requireMaster(sessionId, masterToken);
        int published = 0;
        for (Job job : jobs.findBySession_IdOrderByCreatedAtDesc(sessionId)) {
            if (job.isPublished()) {
                published += 1;
            }
        }
        int active = (int) workers.findBySession_IdOrderByJoinedAtAsc(sessionId).stream()
                .filter(worker -> worker.getLeftAt() == null && worker.isConnected())
                .count();
        long awaiting = submissions.countBySessionIdAndReviewStatus(sessionId, Submission.AWAITING);
        long approved = submissions.countBySessionIdAndReviewStatus(sessionId, Submission.APPROVED);
        long revision = submissions.countBySessionIdAndReviewStatus(sessionId, Submission.REVISION);
        int projectCount = (int) projects.countBySession_Id(sessionId);
        int running = (int) tasks.countByJob_Session_IdAndStatusIn(sessionId, List.of(Task.ASSIGNED, Task.RUNNING));
        int completed = (int) tasks.countByJob_Session_IdAndStatus(sessionId, Task.COMPLETED);
        int failed = (int) tasks.countByJob_Session_IdAndStatus(sessionId, Task.FAILED);
        return new Wire.OwnerSummary(
                projectCount,
                published,
                active,
                running,
                completed,
                (int) awaiting,
                (int) approved,
                failed,
                (int) revision
        );
    }

    @Transactional(readOnly = true)
    public List<Wire.NotificationView> notifications(String userToken) {
        User user = accounts.requireUser(userToken);
        return notifications.findByUserIdOrderByCreatedAtDesc(user.getId(), PageRequest.of(0, 40)).stream()
                .map(row -> new Wire.NotificationView(
                        row.getId(),
                        row.getKind(),
                        row.getTitle(),
                        row.getBody(),
                        row.getSessionId(),
                        kit.iso(row.getCreatedAt()),
                        row.getReadAt() != null
                ))
                .toList();
    }

    @Transactional
    public void markRead(String notificationId, String userToken) {
        User user = accounts.requireUser(userToken);
        Notification row = notifications.findById(notificationId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "notification not found"));
        if (!row.getUserId().equals(user.getId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "notification belongs to another account");
        }
        row.setReadAt(kit.now());
    }

    public String reviewStatusForResult(String resultId) {
        return submissions.findByResultId(resultId).map(Submission::getReviewStatus).orElse(null);
    }

    public long countAwaiting(String sessionId) {
        return submissions.countBySessionIdAndReviewStatus(sessionId, Submission.AWAITING);
    }

    public long countForWorker(String workerId, String status) {
        return submissions.countByWorkerIdAndReviewStatus(workerId, status);
    }

    private Wire.SubmissionView view(Submission row) {
        Job job = jobs.findById(row.getJobId()).orElse(null);
        Worker worker = workers.findById(row.getWorkerId()).orElse(null);
        TaskResult result = results.findById(row.getResultId()).orElse(null);
        Task task = tasks.findById(row.getTaskId()).orElse(null);
        TaskCheckpoint checkpoint = checkpoints.findFirstByTask_IdOrderByCreatedAtDesc(row.getTaskId()).orElse(null);
        SessionMember membership = members.findFirstByWorkerIdAndRemovedAtIsNull(row.getWorkerId()).orElse(null);
        User account = membership == null ? null : membership.getUser();
        String payload = result == null || result.getPayload() == null ? null : clip(result.getPayload(), 8_000);
        List<Wire.ReviewActionView> history = actions.findBySubmissionIdOrderByCreatedAtAsc(row.getId()).stream()
                .map(item -> new Wire.ReviewActionView(item.getId(), item.getAction(), item.getNote(), item.getActorUserId(), kit.iso(item.getCreatedAt())))
                .toList();
        return new Wire.SubmissionView(
                row.getId(),
                row.getSessionId(),
                row.getJobId(),
                job == null ? "" : job.getName(),
                row.getTaskId(),
                row.getAttemptId(),
                row.getResultId(),
                row.getWorkerId(),
                worker == null ? "" : worker.getDisplayName(),
                account == null ? null : account.getId(),
                account == null ? null : account.getEmail(),
                row.getWorkMode(),
                job == null ? "" : job.getKind(),
                row.getReviewStatus(),
                row.isValidationValid(),
                row.getValidationReason(),
                row.getContributorNotes(),
                row.getOwnerNotes(),
                result == null ? null : result.getValue(),
                payload,
                task == null ? null : task.getAttemptNumber(),
                task == null ? null : task.getStartUnit(),
                task == null ? null : task.getEndUnit(),
                result == null ? null : result.getElapsedMs(),
                checkpoint == null ? null : checkpoint.getStep(),
                checkpoint == null ? null : checkpoint.getSumValue(),
                kit.iso(row.getCreatedAt()),
                kit.iso(row.getReviewedAt()),
                history
        );
    }

    private void writeAction(String submissionId, String actor, String action, String note) {
        ReviewAction row = new ReviewAction();
        row.setId(kit.newId());
        row.setSubmissionId(submissionId);
        row.setActorUserId(actor);
        row.setAction(action);
        row.setNote(note == null ? "" : note);
        row.setCreatedAt(kit.now());
        actions.save(row);
    }

    private void notifyOwners(String sessionId, String kind, String title, String body) {
        for (SessionMember member : members.findBySession_IdOrderByCreatedAtAsc(sessionId)) {
            if (SessionMember.OWNER.equals(member.getRole()) && member.getRemovedAt() == null) {
                push(member.getUser().getId(), sessionId, kind, title, body);
            }
        }
    }

    private void notifyWorkerUser(Worker worker, String sessionId, String kind, String title, String body) {
        for (SessionMember member : members.findBySession_IdOrderByCreatedAtAsc(sessionId)) {
            if (worker.getId().equals(member.getWorkerId()) && member.getRemovedAt() == null) {
                push(member.getUser().getId(), sessionId, kind, title, body);
            }
        }
    }

    private void push(String userId, String sessionId, String kind, String title, String body) {
        Notification row = new Notification();
        row.setId(kit.newId());
        row.setUserId(userId);
        row.setSessionId(sessionId);
        row.setKind(kind);
        row.setTitle(clip(title, 120));
        row.setBody(clip(body, 500));
        row.setCreatedAt(kit.now());
        notifications.save(row);
    }

    private static String clip(String value, int limit) {
        if (value == null) {
            return "";
        }
        return value.length() <= limit ? value : value.substring(0, limit);
    }

    /** Narrow interface so TaskService can call without importing TaskAttempt into every path. */
    public record TaskAttemptLike(String id) {
    }
}
