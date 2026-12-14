package com.computelink.service;

import com.computelink.domain.Job;
import com.computelink.domain.Submission;
import com.computelink.domain.Task;
import com.computelink.domain.Worker;
import com.computelink.dto.Wire;
import com.computelink.repository.JobRepository;
import com.computelink.repository.SubmissionRepository;
import com.computelink.repository.TaskRepository;
import com.computelink.repository.WorkerRepository;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AssistantService {

    private final CoordinatorKit kit;
    private final JobRepository jobs;
    private final WorkerRepository workers;
    private final TaskRepository tasks;
    private final SubmissionRepository submissions;
    private final ReviewService reviews;

    public AssistantService(
            CoordinatorKit kit,
            JobRepository jobs,
            WorkerRepository workers,
            TaskRepository tasks,
            SubmissionRepository submissions,
            ReviewService reviews
    ) {
        this.kit = kit;
        this.jobs = jobs;
        this.workers = workers;
        this.tasks = tasks;
        this.submissions = submissions;
        this.reviews = reviews;
    }

    @Transactional(readOnly = true)
    public Wire.AssistantReply ask(String sessionId, String masterToken, String question) {
        kit.requireMaster(sessionId, masterToken);
        String q = question == null ? "" : question.toLowerCase(Locale.ROOT);
        List<String> evidence = new ArrayList<>();
        List<Worker> live = workers.findBySession_IdOrderByJoinedAtAsc(sessionId);
        List<Job> jobRows = jobs.findBySession_IdOrderByCreatedAtDesc(sessionId);
        List<Task> taskRows = tasks.findByJob_Session_IdOrderByCreatedAtAscStartUnitAsc(sessionId);
        long awaiting = reviews.countAwaiting(sessionId);
        long offline = live.stream().filter(worker -> worker.getLeftAt() == null && !worker.isConnected()).count();
        long failed = taskRows.stream().filter(task -> Task.FAILED.equals(task.getStatus())).count();
        long running = taskRows.stream().filter(task -> Task.RUNNING.equals(task.getStatus()) || Task.ASSIGNED.equals(task.getStatus())).count();
        evidence.add("workers=" + live.size());
        evidence.add("awaiting_reviews=" + awaiting);
        evidence.add("offline=" + offline);
        evidence.add("failed_tasks=" + failed);
        evidence.add("running_or_assigned=" + running);

        if (q.contains("await") || q.contains("approv") || q.contains("review") || q.contains("submission")) {
            List<Submission> rows = submissions.findBySessionIdAndReviewStatusOrderByCreatedAtDesc(sessionId, Submission.AWAITING);
            for (Submission row : rows.stream().limit(5).toList()) {
                evidence.add("submission=" + row.getId().substring(0, 8) + " task=" + row.getTaskId().substring(0, 8));
            }
            return new Wire.AssistantReply(
                    awaiting == 0
                            ? "No submissions are awaiting owner review right now."
                            : awaiting + " submission(s) await review. Open Submissions & Reviews and inspect validation evidence before approving.",
                    "rule-based",
                    evidence
            );
        }
        if (q.contains("fail") || q.contains("why")) {
            return new Wire.AssistantReply(
                    failed == 0
                            ? "There are no failed tasks in this session right now."
                            : failed + " task(s) failed validation or expired leases. Check Failure Recovery and the task list for attempt history.",
                    "rule-based",
                    evidence
            );
        }
        if (q.contains("disconnect") || q.contains("offline")) {
            return new Wire.AssistantReply(
                    offline == 0
                            ? "No connected workers are currently marked offline."
                            : offline + " worker(s) are offline but still members until they leave. Topology keeps them visible.",
                    "rule-based",
                    evidence
            );
        }
        if (q.contains("suitable") || q.contains("contributor") || q.contains("device") || q.contains("performance")) {
            Worker best = live.stream()
                    .filter(worker -> worker.getLeftAt() == null && worker.isConnected() && !worker.isPaused())
                    .sorted((left, right) -> {
                        double a = left.getBenchmarkMs() == null ? Double.MAX_VALUE : left.getBenchmarkMs();
                        double b = right.getBenchmarkMs() == null ? Double.MAX_VALUE : right.getBenchmarkMs();
                        return Double.compare(a, b);
                    })
                    .findFirst()
                    .orElse(null);
            if (best == null) {
                return new Wire.AssistantReply("No online workers are available to recommend.", "rule-based", evidence);
            }
            evidence.add("recommended_worker=" + best.getId().substring(0, 8));
            evidence.add("benchmark_ms=" + best.getBenchmarkMs());
            return new Wire.AssistantReply(
                    "Among online workers, " + best.getDisplayName() + " currently has the lowest stored benchmark"
                            + (best.getBenchmarkMs() == null ? "." : " (" + Math.round(best.getBenchmarkMs()) + " ms).")
                            + " This is not a measured throughput comparison across jobs.",
                    "rule-based",
                    evidence
            );
        }
        if (q.contains("delay") || q.contains("running") || q.contains("reassign")) {
            return new Wire.AssistantReply(
                    running == 0
                            ? "No tasks are assigned or running right now."
                            : running + " task(s) are assigned or running. Expired leases are recovered by the coordinator sweep; reassignment keeps attempt history.",
                    "rule-based",
                    evidence
            );
        }
        if (q.contains("divid") || q.contains("workload") || q.contains("chunk")) {
            Job first = jobRows.stream().filter(Job::isPublished).findFirst().orElse(null);
            return new Wire.AssistantReply(
                    first == null
                            ? "Publish a job before asking how to divide it."
                            : "Published job " + first.getName() + " uses chunk size " + first.getChunkSize()
                                    + " and " + first.getTotalUnits() + " total units. Smaller chunks help slower browsers; larger chunks reduce claim overhead.",
                    "rule-based",
                    evidence
            );
        }
        return new Wire.AssistantReply(
                "This is a rule-based operational assistant over live coordinator records. Ask about reviews, failures, offline workers, suitable contributors, delayed tasks, or workload division.",
                "rule-based",
                evidence
        );
    }
}
