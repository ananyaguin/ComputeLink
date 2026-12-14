package com.computelink.controller;

import com.computelink.dto.Wire;
import com.computelink.service.ContributionService;
import com.computelink.service.ReviewService;
import com.computelink.service.TaskService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class ReviewController {

    private final ReviewService reviews;
    private final TaskService tasks;
    private final ContributionService contribution;

    public ReviewController(ReviewService reviews, TaskService tasks, ContributionService contribution) {
        this.reviews = reviews;
        this.tasks = tasks;
        this.contribution = contribution;
    }

    @GetMapping("/api/sessions/{sessionId}/submissions")
    public List<Wire.SubmissionView> submissions(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @RequestHeader(value = "X-User-Token", required = false) String userToken
    ) {
        if (masterToken != null && !masterToken.isBlank()) {
            return reviews.listForMaster(sessionId, masterToken);
        }
        return reviews.listForMember(sessionId, userToken);
    }

    @PostMapping("/api/submissions/{submissionId}/approve")
    public Wire.SubmissionView approve(
            @PathVariable String submissionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @RequestBody(required = false) Wire.NoteBody body
    ) {
        return reviews.decide(submissionId, masterToken, "approve", body == null ? "" : body.note());
    }

    @PostMapping("/api/submissions/{submissionId}/revise")
    public Wire.SubmissionView revise(
            @PathVariable String submissionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @Valid @RequestBody Wire.NoteBody body
    ) {
        return reviews.decide(submissionId, masterToken, "revise", body.note());
    }

    @PostMapping("/api/submissions/{submissionId}/reject")
    public Wire.SubmissionView reject(
            @PathVariable String submissionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @Valid @RequestBody Wire.NoteBody body
    ) {
        return reviews.decide(submissionId, masterToken, "reject", body.note());
    }

    @PostMapping("/api/submissions/{submissionId}/reopen")
    public Wire.SubmissionView reopen(
            @PathVariable String submissionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @Valid @RequestBody Wire.NoteBody body
    ) {
        return reviews.decide(submissionId, masterToken, "reopen", body.note());
    }

    @GetMapping("/api/sessions/{sessionId}/notices")
    public List<Wire.NoticeView> notices(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @RequestHeader(value = "X-User-Token", required = false) String userToken
    ) {
        if (masterToken != null && !masterToken.isBlank()) {
            return reviews.ownerNotices(sessionId, masterToken);
        }
        return reviews.contributorNotices(sessionId, userToken);
    }

    @PostMapping("/api/sessions/{sessionId}/assistant")
    public Wire.AssistantView ask(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @Valid @RequestBody Wire.AskBody body
    ) {
        return reviews.ask(sessionId, masterToken, body.question());
    }

    @GetMapping("/api/sessions/{sessionId}/jobs/{jobId}/assessment")
    public Wire.AssessmentView assessment(
            @PathVariable String sessionId,
            @PathVariable String jobId,
            @RequestHeader(value = "X-User-Token", required = false) String userToken
    ) {
        return contribution.assess(sessionId, jobId, userToken);
    }

    @PostMapping("/api/tasks/{taskId}/draft")
    public void draft(
            @PathVariable String taskId,
            @RequestHeader(value = "X-Worker-Id", required = false) String workerId,
            @RequestHeader(value = "X-Worker-Token", required = false) String workerToken,
            @Valid @RequestBody Wire.TextBody body
    ) {
        tasks.saveHumanDraft(taskId, workerId, workerToken, body);
    }

    @PostMapping("/api/tasks/{taskId}/text")
    public Wire.ResultView text(
            @PathVariable String taskId,
            @RequestHeader(value = "X-Worker-Id", required = false) String workerId,
            @RequestHeader(value = "X-Worker-Token", required = false) String workerToken,
            @Valid @RequestBody Wire.TextBody body
    ) {
        return tasks.submitHuman(taskId, workerId, workerToken, body);
    }
}
