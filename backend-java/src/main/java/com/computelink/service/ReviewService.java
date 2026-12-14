package com.computelink.service;

import com.computelink.domain.HumanDraft;
import com.computelink.domain.Job;
import com.computelink.domain.Notice;
import com.computelink.domain.ReviewEvent;
import com.computelink.domain.Session;
import com.computelink.domain.SessionMember;
import com.computelink.domain.Submission;
import com.computelink.domain.Task;
import com.computelink.domain.User;
import com.computelink.domain.Worker;
import com.computelink.dto.Wire;
import com.computelink.repository.HumanDraftRepository;
import com.computelink.repository.NoticeRepository;
import com.computelink.repository.ReviewEventRepository;
import com.computelink.repository.SessionMemberRepository;
import com.computelink.repository.SubmissionRepository;
import com.computelink.repository.TaskRepository;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ReviewService {

    private final CoordinatorKit kit;
    private final AccountService accounts;
    private final SubmissionRepository submissions;
    private final ReviewEventRepository events;
    private final NoticeRepository notices;
    private final HumanDraftRepository drafts;
    private final SessionMemberRepository members;
    private final TaskRepository tasks;

    public ReviewService(
            CoordinatorKit kit,
            AccountService accounts,
            SubmissionRepository submissions,
            ReviewEventRepository events,
            NoticeRepository notices,
            HumanDraftRepository drafts,
            SessionMemberRepository members,
            TaskRepository tasks
    ) {
        this.kit = kit;
        this.accounts = accounts;
        this.submissions = submissions;
        this.events = events;
        this.notices = notices;
        this.drafts = drafts;
        this.members = members;
        this.tasks = tasks;
    }

    @Transactional
    public void record(Task task, Worker worker, String attemptId, String body) {
        LocalDateTime now = kit.now();
        Submission row = new Submission();
        row.setId(kit.newId());
        row.setTask(task);
        row.setJob(task.getJob());
        row.setWorker(worker);
        row.setAttemptId(attemptId);
        row.setBody(clip(body, 20_000));
        row.setStatus(Submission.AWAITING);
        row.setCreatedAt(now);
        row.setUpdatedAt(now);
        submissions.save(row);
        Session session = task.getJob().getSession();
        tell(session, Notice.OWNER, null, "submission.awaiting", worker.getDisplayName() + " submitted task " + task.getId().substring(0, 8));
        members.findByWorkerId(worker.getId()).ifPresent(member ->
                tell(session, Notice.CONTRIBUTOR, member.getUser().getId(), "submission.awaiting", "Task " + task.getId().substring(0, 8) + " is waiting for the owner.")
        );
        kit.log(session, "submission.awaiting", "Task " + task.getId().substring(0, 8) + " is waiting for owner review");
    }

    @Transactional(readOnly = true)
    public List<Wire.SubmissionView> listForMaster(String sessionId, String masterToken) {
        kit.requireMaster(sessionId, masterToken);
        return submissions.findByJob_Session_IdOrderByCreatedAtDesc(sessionId).stream().map(this::view).toList();
    }

    @Transactional(readOnly = true)
    public List<Wire.SubmissionView> listForMember(String sessionId, String userToken) {
        User user = accounts.requireUser(userToken);
        SessionMember member = members.findBySession_IdAndUser_Id(sessionId, user.getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "You are not a member of this session."));
        if (member.getWorkerId() == null) {
            return List.of();
        }
        return submissions.findByWorker_IdOrderByCreatedAtDesc(member.getWorkerId()).stream()
                .filter(row -> row.getJob().getSession().getId().equals(sessionId))
                .map(this::view)
                .toList();
    }

    @Transactional
    public Wire.SubmissionView decide(String submissionId, String masterToken, String action, String note) {
        Submission row = submissions.findById(submissionId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "submission not found"));
        kit.requireMaster(row.getJob().getSession().getId(), masterToken);
        String text = note == null ? "" : note.trim();
        LocalDateTime now = kit.now();
        switch (action) {
            case "approve" -> {
                if (!Submission.AWAITING.equals(row.getStatus())) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "only a submission waiting for review can be approved");
                }
                row.setStatus(Submission.APPROVED);
                event(row, "approved", text, now);
                tellBoth(row, "Result approved.");
            }
            case "revise" -> {
                if (text.isBlank()) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "feedback is required");
                }
                if (!Submission.AWAITING.equals(row.getStatus())) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "this submission is not waiting for review");
                }
                row.setStatus(Submission.REVISION);
                event(row, "revision_requested", text, now);
                reopenTask(row.getTask(), now);
                tellBoth(row, "Changes requested.");
            }
            case "reject" -> {
                if (text.isBlank()) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "a rejection reason is required");
                }
                if (!Submission.AWAITING.equals(row.getStatus())) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "this submission is not waiting for review");
                }
                row.setStatus(Submission.REJECTED);
                event(row, "rejected", text, now);
                tellBoth(row, "Result rejected.");
            }
            case "reopen" -> {
                if (text.isBlank()) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "a reason is required to reopen an approval");
                }
                if (!Submission.APPROVED.equals(row.getStatus())) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "only an approved submission can be reopened");
                }
                row.setStatus(Submission.AWAITING);
                event(row, "reopened", text, now);
                tellBoth(row, "Approval reopened.");
            }
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "unsupported review action");
        }
        row.setUpdatedAt(now);
        submissions.save(row);
        kit.publish(row.getJob().getSession().getId(), "tasks");
        return view(row);
    }

    @Transactional
    public void saveDraft(String taskId, String workerId, String body) {
        HumanDraft draft = drafts.findByTaskIdAndWorkerId(taskId, workerId).orElseGet(HumanDraft::new);
        draft.setTaskId(taskId);
        draft.setWorkerId(workerId);
        draft.setBody(clip(body, 20_000));
        draft.setUpdatedAt(kit.now());
        drafts.save(draft);
    }

    @Transactional(readOnly = true)
    public String draft(String taskId, String workerId) {
        return drafts.findByTaskIdAndWorkerId(taskId, workerId).map(HumanDraft::getBody).orElse("");
    }

    @Transactional(readOnly = true)
    public List<Wire.NoticeView> ownerNotices(String sessionId, String masterToken) {
        kit.requireMaster(sessionId, masterToken);
        return notices.findTop30BySession_IdAndAudienceOrderByCreatedAtDesc(sessionId, Notice.OWNER).stream().map(this::notice).toList();
    }

    @Transactional(readOnly = true)
    public List<Wire.NoticeView> contributorNotices(String sessionId, String userToken) {
        User user = accounts.requireUser(userToken);
        return notices.findTop30BySession_IdAndAudienceAndUserIdOrderByCreatedAtDesc(sessionId, Notice.CONTRIBUTOR, user.getId())
                .stream()
                .map(this::notice)
                .toList();
    }

    @Transactional
    @Transactional
    public void jobPublished(Session session, String jobName) {
        tell(session, Notice.OWNER, null, "job.published", jobName + " is available to contributors.");
        for (SessionMember member : members.findBySession_IdOrderByCreatedAtAsc(session.getId())) {
            if (member.getRemovedAt() != null || !SessionMember.CONTRIBUTOR.equals(member.getRole())) {
                continue;
            }
            tell(session, Notice.CONTRIBUTOR, member.getUser().getId(), "job.published", jobName + " is available.");
        }
    }

    public void tell(Session session, String audience, String userId, String kind, String message) {
        Notice notice = new Notice();
        notice.setSession(session);
        notice.setAudience(audience);
        notice.setUserId(userId);
        notice.setKind(kind);
        notice.setMessage(clip(message, 300));
        notice.setCreatedAt(kit.now());
        notices.save(notice);
    }

    @Transactional(readOnly = true)
    public Wire.AssistantView ask(String sessionId, String masterToken, String question) {
        kit.requireMaster(sessionId, masterToken);
        String asked = question == null ? "" : question.toLowerCase(Locale.ROOT);
        List<Submission> rows = submissions.findByJob_Session_IdOrderByCreatedAtDesc(sessionId);
        long waiting = rows.stream().filter(row -> Submission.AWAITING.equals(row.getStatus())).count();
        long approved = rows.stream().filter(row -> Submission.APPROVED.equals(row.getStatus())).count();
        String answer;
        if (asked.contains("approv") || asked.contains("review") || asked.contains("await")) {
            answer = waiting + " submission" + (waiting == 1 ? "" : "s") + " await review. " + approved + " are approved. Java validation is not owner approval.";
        } else if (asked.contains("fail")) {
            answer = "Failed tasks stay in Task Distribution. A failed checksum is not sent to the review queue.";
        } else if (asked.contains("divid") || asked.contains("partition") || asked.contains("split")) {
            answer = "Hash chain and sum of squares split on the step count. Mandelbrot splits into tiles. Text correction splits on blank lines. There is no measured speedup figure for this session.";
        } else {
            answer = "This session has " + rows.size() + " submissions, " + waiting + " awaiting review. Ask about approvals, failures, or how to divide a workload.";
        }
        List<String> evidence = rows.stream().limit(5).map(row -> row.getTask().getId()).toList();
        return new Wire.AssistantView(
                "Operational assistant. No language model is configured.",
                answer,
                evidence
        );
    }

    private void reopenTask(Task task, LocalDateTime now) {
        Task stored = tasks.lockById(task.getId()).orElse(task);
        stored.setStatus(Task.REQUEUED);
        stored.setAssignedWorker(null);
        stored.setLeaseToken(null);
        stored.setLeaseExpiresAt(null);
        stored.setCompletedAt(null);
        stored.setResultId(null);
        kit.log(stored.getJob().getSession(), "task.requeued", "Task " + stored.getId().substring(0, 8) + " returned for revision");
    }

    private void tellBoth(Submission row, String message) {
        Session session = row.getJob().getSession();
        tell(session, Notice.OWNER, null, "review." + row.getStatus(), message + " Task " + row.getTask().getId().substring(0, 8));
        members.findByWorkerId(row.getWorker().getId()).ifPresent(member ->
                tell(session, Notice.CONTRIBUTOR, member.getUser().getId(), "review." + row.getStatus(), message)
        );
    }

    private void event(Submission row, String action, String note, LocalDateTime now) {
        ReviewEvent event = new ReviewEvent();
        event.setId(kit.newId());
        event.setSubmission(row);
        event.setAction(action);
        event.setNote(clip(note, 500));
        event.setCreatedAt(now);
        events.save(event);
        kit.log(row.getJob().getSession(), "review." + action, "Submission " + row.getId().substring(0, 8) + " " + action);
    }

    private Wire.SubmissionView view(Submission row) {
        List<Wire.ReviewEventView> history = events.findBySubmission_IdOrderByCreatedAtAsc(row.getId()).stream()
                .map(event -> new Wire.ReviewEventView(event.getAction(), event.getNote(), kit.iso(event.getCreatedAt())))
                .toList();
        return new Wire.SubmissionView(
                row.getId(),
                row.getTask().getId(),
                row.getJob().getId(),
                row.getJob().getName(),
                row.getJob().getKind(),
                row.getJob().getWorkMode(),
                row.getWorker().getId(),
                row.getWorker().getDisplayName(),
                row.getStatus(),
                row.getBody(),
                kit.iso(row.getCreatedAt()),
                history
        );
    }

    private Wire.NoticeView notice(Notice notice) {
        return new Wire.NoticeView(notice.getId(), notice.getKind(), notice.getMessage(), kit.iso(notice.getCreatedAt()), notice.getReadAt() != null);
    }

    private static String clip(String value, int limit) {
        if (value == null) {
            return "";
        }
        String trimmed = value.trim();
        return trimmed.length() <= limit ? trimmed : trimmed.substring(0, limit);
    }
}
