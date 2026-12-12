package com.computelink.controller;

import com.computelink.dto.Wire;
import com.computelink.service.JobService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class JobController {

    private final JobService jobs;

    public JobController(JobService jobs) {
        this.jobs = jobs;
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
}
