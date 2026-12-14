package com.computelink.controller;

import com.computelink.dto.Wire;
import com.computelink.service.TaskService;
import jakarta.validation.Valid;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class TaskController {

    private final TaskService tasks;

    public TaskController(TaskService tasks) {
        this.tasks = tasks;
    }

    @GetMapping("/api/sessions/{sessionId}/tasks")
    public List<Wire.TaskView> list(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return tasks.list(sessionId, masterToken);
    }

    @GetMapping("/api/workers/{workerId}/work")
    public List<Wire.WorkItem> history(
            @PathVariable String workerId,
            @RequestHeader(value = "X-Worker-Token", required = false) String workerToken
    ) {
        return tasks.history(workerId, workerToken);
    }

    @PostMapping("/api/sessions/{sessionId}/tasks/claim")
    public Wire.ClaimView claim(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Worker-Id", required = false) String workerId,
            @RequestHeader(value = "X-Worker-Token", required = false) String workerToken
    ) {
        return tasks.claim(sessionId, workerId, workerToken);
    }

    @GetMapping("/api/tasks/{taskId}")
    public Wire.TaskView get(
            @PathVariable String taskId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return tasks.get(taskId, masterToken);
    }

    @PostMapping("/api/tasks/{taskId}/checkpoint")
    public Map<String, Boolean> checkpoint(
            @PathVariable String taskId,
            @RequestHeader(value = "X-Worker-Id", required = false) String workerId,
            @RequestHeader(value = "X-Worker-Token", required = false) String workerToken,
            @Valid @RequestBody Wire.CheckpointRequest request
    ) {
        tasks.checkpoint(taskId, workerId, workerToken, request);
        return Map.of("ok", true);
    }

    @PostMapping("/api/tasks/{taskId}/progress")
    public Wire.ProgressView progress(
            @PathVariable String taskId,
            @RequestHeader(value = "X-Worker-Id", required = false) String workerId,
            @RequestHeader(value = "X-Worker-Token", required = false) String workerToken,
            @Valid @RequestBody Wire.AttemptRequest request
    ) {
        return tasks.progress(taskId, workerId, workerToken, request);
    }

    @PostMapping("/api/tasks/{taskId}/result")
    public Wire.ResultView result(
            @PathVariable String taskId,
            @RequestHeader(value = "X-Worker-Id", required = false) String workerId,
            @RequestHeader(value = "X-Worker-Token", required = false) String workerToken,
            @Valid @RequestBody Wire.AttemptRequest request
    ) {
        return tasks.result(taskId, workerId, workerToken, request);
    }

    @PostMapping("/api/tasks/{taskId}/release")
    public Wire.ReleaseView release(
            @PathVariable String taskId,
            @RequestHeader(value = "X-Worker-Id", required = false) String workerId,
            @RequestHeader(value = "X-Worker-Token", required = false) String workerToken,
            @Valid @RequestBody Wire.AttemptRequest request
    ) {
        return tasks.release(taskId, workerId, workerToken, request);
    }

    @PostMapping("/api/tasks/{taskId}/requeue")
    public Wire.TaskView requeue(
            @PathVariable String taskId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return tasks.requeue(taskId, masterToken);
    }
}
