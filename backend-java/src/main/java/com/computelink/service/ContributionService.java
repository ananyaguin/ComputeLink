package com.computelink.service;

import com.computelink.domain.Job;
import com.computelink.domain.JobGrant;
import com.computelink.domain.Session;
import com.computelink.domain.SessionMember;
import com.computelink.domain.Task;
import com.computelink.domain.User;
import com.computelink.domain.Worker;
import com.computelink.dto.Wire;
import com.computelink.repository.JobGrantRepository;
import com.computelink.repository.JobRepository;
import com.computelink.repository.SessionMemberRepository;
import com.computelink.repository.TaskRepository;
import com.computelink.repository.WorkerRepository;
import com.computelink.workload.Workloads;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ContributionService {

    private final CoordinatorKit kit;
    private final AccountService accounts;
    private final WorkerService workers;
    private final JobRepository jobs;
    private final JobGrantRepository grants;
    private final TaskRepository tasks;
    private final WorkerRepository workerRows;
    private final SessionMemberRepository members;
    private final ReviewService reviews;
    private final AiAdvisor advisor;

    public ContributionService(
            CoordinatorKit kit,
            AccountService accounts,
            WorkerService workers,
            JobRepository jobs,
            JobGrantRepository grants,
            TaskRepository tasks,
            WorkerRepository workerRows,
            SessionMemberRepository members,
            ReviewService reviews,
            AiAdvisor advisor
    ) {
        this.kit = kit;
        this.accounts = accounts;
        this.workers = workers;
        this.jobs = jobs;
        this.grants = grants;
        this.tasks = tasks;
        this.workerRows = workerRows;
        this.members = members;
        this.reviews = reviews;
        this.advisor = advisor;
    }

    public List<Wire.WorkloadView> catalog() {
        return Workloads.all().stream().map(spec -> new Wire.WorkloadView(
                spec.id(),
                spec.version(),
                spec.category(),
                spec.categoryLabel(),
                spec.name(),
                spec.description(),
                spec.workMode(),
                spec.executable(),
                spec.checkpoint(),
                spec.gpu(),
                spec.minCores(),
                spec.fields(),
                spec.unavailableReason()
        )).toList();
    }

    @Transactional(readOnly = true)
    public List<Wire.OfferView> invitationOffers(String token, String userToken) {
        Session session = workers.requireInvitation(token);
        User user = userToken == null || userToken.isBlank() ? null : accounts.requireUser(userToken);
        return offers(session, user);
    }

    @Transactional(readOnly = true)
    public List<Wire.OfferView> sessionOffers(String sessionId, String userToken) {
        return offers(kit.requireSession(sessionId), accounts.requireUser(userToken));
    }

    @Transactional
    public Wire.OfferView act(String sessionId, String jobId, String action, String userToken) {
        Worker worker = memberWorker(sessionId, userToken);
        apply(worker, jobId, action);
        return offer(jobs.findById(jobId).orElseThrow(), worker, grants.findByJob_IdAndWorker_Id(jobId, worker.getId()).orElse(null));
    }

    @Transactional
    public int startPublished(String sessionId, String workerId, String workerToken) {
        Worker worker = workerRows.lockById(workerId == null ? "" : workerId).orElse(null);
        if (worker == null || !kit.tokenOk(worker.getWorkerTokenHash(), workerToken)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid worker token");
        }
        if (!worker.getSession().getId().equals(sessionId) || worker.getLeftAt() != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "worker has left the session");
        }
        int started = 0;
        for (Job job : jobs.findBySession_IdOrderByCreatedAtDesc(sessionId)) {
            if (!job.isPublished() || Workloads.requireExecutable(job.getKind()) == null) {
                continue;
            }
            if (Workloads.ineligible(
                    Workloads.find(job.getKind()),
                    worker.getHardwareConcurrency(),
                    worker.getDeviceMemoryGb(),
                    worker.isGpuAvailable(),
                    readRequirements(job)
            ) != null) {
                continue;
            }
            apply(worker, job.getId(), "accept");
            apply(worker, job.getId(), "start");
            started += 1;
        }
        return started;
    }

    private List<Wire.OfferView> offers(Session session, User user) {
        Worker worker = linked(session, user);
        List<JobGrant> owned = worker == null ? List.of() : grants.findByWorker_Id(worker.getId());
        List<Wire.OfferView> rows = new ArrayList<>();
        for (Job job : jobs.findBySession_IdOrderByCreatedAtDesc(session.getId())) {
            if (!job.isPublished() || Workloads.requireExecutable(job.getKind()) == null) {
                continue;
            }
            JobGrant grant = null;
            if (worker != null) {
                for (JobGrant candidate : owned) {
                    if (candidate.getJob().getId().equals(job.getId())) {
                        grant = candidate;
                    }
                }
            }
            rows.add(offer(job, worker, grant));
        }
        return rows;
    }

    private Wire.OfferView offer(Job job, Worker worker, JobGrant grant) {
        Workloads.Spec spec = Workloads.find(job.getKind());
        Map<String, Object> requirements = readRequirements(job);
        String blocked = worker == null
                ? "Join the session before this device can be checked."
                : Workloads.ineligible(spec, worker.getHardwareConcurrency(), worker.getDeviceMemoryGb(), worker.isGpuAvailable(), requirements);
        String eligibility = blocked;
        if (job.isPaused()) {
            eligibility = blocked == null ? "The owner paused this job." : blocked;
        }
        int minCores = spec == null ? 1 : spec.minCores();
        Double minMemory = null;
        boolean gpu = spec != null && spec.gpu();
        if (requirements != null) {
            if (requirements.get("min_cores") instanceof Number number) {
                minCores = number.intValue();
            }
            if (requirements.get("min_memory_gb") instanceof Number number) {
                minMemory = number.doubleValue();
            }
            if (Boolean.TRUE.equals(requirements.get("gpu"))) {
                gpu = true;
            }
        }
        int total = 0;
        int completed = 0;
        for (Task task : tasks.findByJob_IdOrderByStartUnitAsc(job.getId())) {
            total += 1;
            if (Task.COMPLETED.equals(task.getStatus())) {
                completed += 1;
            }
        }
        String explanation = job.getSummary() == null || job.getSummary().isBlank()
                ? (spec == null ? "" : spec.description())
                : job.getSummary();
        Wire.AssessmentView assessment = assess(worker, job, spec, blocked, minCores);
        return new Wire.OfferView(
                job.getId(),
                job.getProject() == null ? job.getSession().getName() : job.getProject().getName(),
                job.getName(),
                job.getCategory(),
                spec == null ? job.getCategory() : spec.categoryLabel(),
                job.getKind(),
                job.getWorkMode() == null ? (spec == null ? Workloads.AUTOMATIC : spec.workMode()) : job.getWorkMode(),
                explanation,
                spec == null ? "" : spec.purpose(),
                spec == null ? "" : spec.calculates(),
                spec == null ? "" : spec.inputNote(),
                spec == null ? "" : spec.outputNote(),
                spec == null ? "" : spec.privacy(),
                "Requirements are the owner's request plus the workload default. Processor and memory figures are browser reports, not measured utilisation.",
                spec == null ? "" : spec.checkpointNote(),
                minCores,
                minMemory,
                gpu,
                blocked == null && worker != null,
                eligibility == null ? "This browser meets the published requirements." : eligibility,
                grant != null,
                grant != null && grant.isContributing(),
                worker == null || worker.getContributionLimit() == null ? 0 : worker.getContributionLimit(),
                total,
                completed,
                job.isPaused() ? "paused" : job.getStatus(),
                assessment
        );
    }

    private Wire.AssessmentView assess(Worker worker, Job job, Workloads.Spec spec, String blocked, int minCores) {
        if (worker == null) {
            return new Wire.AssessmentView(
                    false,
                    "Join the session before this device can be assessed.",
                    "No worker telemetry yet.",
                    "Unknown until you join.",
                    "No duration estimate until this device has run work.",
                    "",
                    "java-fallback"
            );
        }
        int units = Math.max(1, job.getChunkSize());
        if (blocked == null && !Workloads.HUMAN.equals(job.getWorkMode())) {
            Wire.AssessmentView fromAi = advisor.assessDevice(worker, job.getKind(), units);
            if (fromAi != null) {
                return fromAi;
            }
        }
        boolean suitable = blocked == null;
        String size = Workloads.HUMAN.equals(job.getWorkMode())
                ? "One interactive record at a time."
                : "Use the job chunk size. Slow benchmarks take smaller ranges in rule mode.";
        String duration = worker.getLastTaskMs() == null
                ? "No measured duration for this device yet."
                : "Recent measured task time on this device: " + Math.round(worker.getLastTaskMs()) + " ms.";
        String warning = blocked == null ? "" : blocked;
        if (worker.getMissedHeartbeats() > 0) {
            warning = warning.isBlank()
                    ? "This device recently missed heartbeats."
                    : warning + " This device recently missed heartbeats.";
        }
        return new Wire.AssessmentView(
                suitable,
                suitable ? "This device meets the published requirements for " + job.getName() + "." : "This device is not eligible for " + job.getName() + ".",
                "Compared against " + minCores + " logical processors requested. Values are browser reports.",
                size,
                duration,
                warning,
                "java-fallback"
        );
    }

    private void apply(Worker worker, String jobId, String action) {
        Job job = jobs.findById(jobId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "job not found"));
        if (!job.getSession().getId().equals(worker.getSession().getId())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "job not found");
        }
        if (!job.isPublished()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This job is not available to contributors.");
        }
        if (Workloads.requireExecutable(job.getKind()) == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, Workloads.ADAPTER_MISSING);
        }
        LocalDateTime now = kit.now();
        JobGrant grant = grants.findByJob_IdAndWorker_Id(job.getId(), worker.getId()).orElse(null);
        switch (action) {
            case "accept" -> {
                if (grant == null) {
                    grant = new JobGrant();
                    grant.setId(kit.newId());
                    grant.setJob(job);
                    grant.setWorker(worker);
                    grant.setAcceptedAt(now);
                    grants.save(grant);
                    kit.log(job.getSession(), "job.accepted", worker.getDisplayName() + " accepted " + job.getName());
                }
            }
            case "start" -> {
                if (grant == null) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "Accept this job before starting.");
                }
                String reason = Workloads.ineligible(
                        Workloads.find(job.getKind()),
                        worker.getHardwareConcurrency(),
                        worker.getDeviceMemoryGb(),
                        worker.isGpuAvailable(),
                        readRequirements(job)
                );
                if (reason != null) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, reason);
                }
                if (grant.getStartedAt() == null) {
                    grant.setStartedAt(now);
                }
                grant.setStoppedAt(null);
                grants.save(grant);
                kit.log(job.getSession(), "job.started", worker.getDisplayName() + " started " + job.getName());
            }
            case "stop" -> {
                if (grant == null || grant.getStartedAt() == null) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "Start this job before stopping new tasks.");
                }
                grant.setStoppedAt(now);
                grants.save(grant);
                kit.log(job.getSession(), "job.stopped", worker.getDisplayName() + " stopped accepting " + job.getName());
            }
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "unsupported contribution action");
        }
    }

    @Transactional(readOnly = true)
    public Wire.ContributorSummary contributorSummary(String sessionId, String userToken) {
        User user = accounts.requireUser(userToken);
        Worker worker = linked(kit.requireSession(sessionId), user);
        List<Wire.OfferView> available = offers(kit.requireSession(sessionId), user);
        int active = 0;
        for (Wire.OfferView offer : available) {
            if (offer.contributing()) {
                active += 1;
            }
        }
        int completed = worker == null ? 0 : (int) tasks.countByAssignedWorker_IdAndStatusIn(worker.getId(), List.of(Task.COMPLETED));
        int pending = worker == null ? 0 : (int) reviews.countForWorker(worker.getId(), com.computelink.domain.Submission.AWAITING);
        int approved = worker == null ? 0 : (int) reviews.countForWorker(worker.getId(), com.computelink.domain.Submission.APPROVED);
        int rejected = worker == null ? 0 : (int) reviews.countForWorker(worker.getId(), com.computelink.domain.Submission.REJECTED);
        String device = worker == null ? "not joined" : worker.isConnected() ? "online" : "offline";
        return new Wire.ContributorSummary(
                user.getDisplayName(),
                user.getEmail(),
                available.size(),
                active,
                completed,
                pending,
                approved,
                rejected,
                device
        );
    }

    private Worker memberWorker(String sessionId, String userToken) {
        User user = accounts.requireUser(userToken);
        SessionMember member = members.findBySession_IdAndUser_Id(sessionId, user.getId()).orElse(null);
        if (member == null || member.getRemovedAt() != null) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You are not an active member of this session.");
        }
        if (member.getWorkerId() == null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Join this session before accepting work.");
        }
        Worker worker = workerRows.lockById(member.getWorkerId()).orElse(null);
        if (worker == null || worker.getLeftAt() != null || !worker.getSession().getId().equals(sessionId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "You left this session. Join again to participate.");
        }
        return worker;
    }

    private Worker linked(Session session, User user) {
        if (user == null) {
            return null;
        }
        SessionMember member = members.findBySession_IdAndUser_Id(session.getId(), user.getId()).orElse(null);
        if (member == null || member.getRemovedAt() != null || member.getWorkerId() == null) {
            return null;
        }
        Worker worker = workerRows.findById(member.getWorkerId()).orElse(null);
        if (worker == null || worker.getLeftAt() != null) {
            return null;
        }
        return worker;
    }

    private Map<String, Object> readRequirements(Job job) {
        return jobs.findById(job.getId()).map(stored -> {
            String raw = stored.getRequirementsJson();
            if (raw == null || raw.isBlank()) {
                return null;
            }
            try {
                return new com.fasterxml.jackson.databind.ObjectMapper().readValue(raw, new com.fasterxml.jackson.core.type.TypeReference<Map<String, Object>>() {
                });
            } catch (Exception exception) {
                return null;
            }
        }).orElse(null);
    }
}
