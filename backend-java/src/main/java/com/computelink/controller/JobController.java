package com.computelink.controller;

import com.computelink.dto.Wire;
import com.computelink.service.ContributionService;
import com.computelink.service.JobService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class JobController {

    private final JobService jobs;
    private final ContributionService contribution;

    public JobController(JobService jobs, ContributionService contribution) {
        this.jobs = jobs;
        this.contribution = contribution;
    }

    @PostMapping("/api/sessions/{sessionId}/jobs")
    public Wire.JobView create(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @Valid @RequestBody Wire.JobRequest request
    ) {
        return jobs.create(sessionId, masterToken, request);
    }

    @GetMapping("/api/sessions/{sessionId}/jobs")
    public List<Wire.JobView> list(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return jobs.list(sessionId, masterToken);
    }

    @GetMapping("/api/jobs/{jobId}")
    public Wire.JobView get(
            @PathVariable String jobId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return jobs.get(jobId, masterToken);
    }

    @GetMapping("/api/jobs/{jobId}/tiles")
    public List<Wire.TileView> tiles(
            @PathVariable String jobId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return jobs.tiles(jobId, masterToken);
    }

    @GetMapping("/api/workloads")
    public List<Wire.WorkloadView> workloads() {
        return contribution.catalog();
    }

    @GetMapping("/api/sessions/{sessionId}/projects")
    public List<Wire.ProjectView> projects(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return jobs.projects(sessionId, masterToken);
    }

    @PostMapping("/api/sessions/{sessionId}/projects")
    public Wire.ProjectView createProject(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @Valid @RequestBody ProjectBody body
    ) {
        return jobs.createProject(sessionId, masterToken, body.name(), body.description());
    }

    @PostMapping("/api/jobs/{jobId}/publish")
    public Wire.JobView publish(
            @PathVariable String jobId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return jobs.publish(jobId, masterToken);
    }

    @PostMapping("/api/jobs/{jobId}/pause")
    public Wire.JobView pause(
            @PathVariable String jobId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return jobs.pause(jobId, masterToken);
    }

    @PostMapping("/api/jobs/{jobId}/resume")
    public Wire.JobView resume(
            @PathVariable String jobId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return jobs.resumeJob(jobId, masterToken);
    }

    @PostMapping("/api/jobs/{jobId}/cancel")
    public Wire.JobView cancel(
            @PathVariable String jobId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return jobs.cancel(jobId, masterToken);
    }

    @GetMapping("/api/invitations/{token}/offers")
    public List<Wire.OfferView> invitationOffers(
            @PathVariable String token,
            @RequestHeader(value = "X-User-Token", required = false) String userToken
    ) {
        return contribution.invitationOffers(token, userToken);
    }

    @GetMapping("/api/sessions/{sessionId}/offers")
    public List<Wire.OfferView> sessionOffers(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-User-Token", required = false) String userToken
    ) {
        return contribution.sessionOffers(sessionId, userToken);
    }

    @PostMapping("/api/sessions/{sessionId}/jobs/{jobId}/accept")
    public Wire.OfferView accept(
            @PathVariable String sessionId,
            @PathVariable String jobId,
            @RequestHeader(value = "X-User-Token", required = false) String userToken
    ) {
        return contribution.act(sessionId, jobId, "accept", userToken);
    }

    @PostMapping("/api/sessions/{sessionId}/jobs/{jobId}/start")
    public Wire.OfferView start(
            @PathVariable String sessionId,
            @PathVariable String jobId,
            @RequestHeader(value = "X-User-Token", required = false) String userToken
    ) {
        return contribution.act(sessionId, jobId, "start", userToken);
    }

    @PostMapping("/api/sessions/{sessionId}/jobs/{jobId}/stop")
    public Wire.OfferView stop(
            @PathVariable String sessionId,
            @PathVariable String jobId,
            @RequestHeader(value = "X-User-Token", required = false) String userToken
    ) {
        return contribution.act(sessionId, jobId, "stop", userToken);
    }

    @PostMapping("/api/sessions/{sessionId}/contribution")
    public Map<String, Integer> startPublished(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Worker-Id", required = false) String workerId,
            @RequestHeader(value = "X-Worker-Token", required = false) String workerToken
    ) {
        return Map.of("started", contribution.startPublished(sessionId, workerId, workerToken));
    }

    public record ProjectBody(@NotBlank @Size(max = 80) String name, @Size(max = 500) String description) {
    }
}
