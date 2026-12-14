package com.computelink.controller;

import com.computelink.dto.Wire;
import com.computelink.service.AssistantService;
import com.computelink.service.ContributionService;
import com.computelink.service.HumanWorkspaceService;
import com.computelink.service.ReviewService;
import jakarta.validation.Valid;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class ReviewController {

    private final ReviewService reviews;
    private final AssistantService assistant;
    private final HumanWorkspaceService human;
    private final ContributionService contribution;

    public ReviewController(
            ReviewService reviews,
            AssistantService assistant,
            HumanWorkspaceService human,
            ContributionService contribution
    ) {
        this.reviews = reviews;
        this.assistant = assistant;
        this.human = human;
        this.contribution = contribution;
    }

    @GetMapping("/api/sessions/{sessionId}/submissions")
    public List<Wire.SubmissionView> list(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @RequestParam(value = "status", required = false) String status
    ) {
        return reviews.list(sessionId, masterToken, status);
    }

    @GetMapping("/api/submissions/{submissionId}")
    public Wire.SubmissionView get(
            @PathVariable String submissionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return reviews.get(submissionId, masterToken);
    }

    @PostMapping("/api/submissions/{submissionId}/review")
    public Wire.SubmissionView review(
            @PathVariable String submissionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @RequestHeader(value = "X-User-Token", required = false) String userToken,
            @Valid @RequestBody Wire.ReviewRequest body
    ) {
        return reviews.review(submissionId, masterToken, userToken, body);
    }

    @GetMapping("/api/workers/{workerId}/submissions")
    public List<Wire.SubmissionView> mine(
            @PathVariable String workerId,
            @RequestHeader(value = "X-Worker-Token", required = false) String workerToken
    ) {
        return reviews.mine(workerId, workerToken);
    }

    @GetMapping("/api/sessions/{sessionId}/owner-summary")
    public Wire.OwnerSummary ownerSummary(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return reviews.ownerSummary(sessionId, masterToken);
    }

    @PostMapping("/api/sessions/{sessionId}/assistant")
    public Wire.AssistantReply assistant(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @Valid @RequestBody Wire.AssistantRequest body
    ) {
        return assistant.ask(sessionId, masterToken, body.question());
    }

    @GetMapping("/api/accounts/notifications")
    public List<Wire.NotificationView> notifications(@RequestHeader(value = "X-User-Token", required = false) String userToken) {
        return reviews.notifications(userToken);
    }

    @PostMapping("/api/accounts/notifications/{notificationId}/read")
    public Map<String, Boolean> read(
            @PathVariable String notificationId,
            @RequestHeader(value = "X-User-Token", required = false) String userToken
    ) {
        reviews.markRead(notificationId, userToken);
        return Map.of("ok", true);
    }

    @PostMapping("/api/tasks/{taskId}/draft")
    public Wire.DraftView saveDraft(
            @PathVariable String taskId,
            @RequestHeader(value = "X-Worker-Id", required = false) String workerId,
            @RequestHeader(value = "X-Worker-Token", required = false) String workerToken,
            @Valid @RequestBody Wire.DraftRequest body
    ) {
        return human.saveDraft(taskId, workerId, workerToken, body.text());
    }

    @GetMapping("/api/tasks/{taskId}/draft")
    public Wire.DraftView loadDraft(
            @PathVariable String taskId,
            @RequestHeader(value = "X-Worker-Id", required = false) String workerId,
            @RequestHeader(value = "X-Worker-Token", required = false) String workerToken
    ) {
        return human.loadDraft(taskId, workerId, workerToken);
    }

    @GetMapping("/api/sessions/{sessionId}/contributor-summary")
    public Wire.ContributorSummary contributorSummary(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-User-Token", required = false) String userToken
    ) {
        return contribution.contributorSummary(sessionId, userToken);
    }
}
