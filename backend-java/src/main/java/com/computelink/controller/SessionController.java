package com.computelink.controller;

import com.computelink.dto.CreateSessionRequest;
import com.computelink.dto.CreatedSessionResponse;
import com.computelink.dto.SessionResponse;
import com.computelink.dto.Wire;
import com.computelink.service.SessionService;
import com.computelink.service.TaskService;
import jakarta.validation.Valid;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/sessions")
public class SessionController {

    private final SessionService sessions;
    private final TaskService tasks;

    @PostMapping("/{sessionId}/schedule/train")
    public Map<String, Object> train(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return tasks.trainMeasured(sessionId, masterToken);
    }

    @GetMapping("/{sessionId}/schedule/decisions")
    public List<Wire.ScheduleDecisionView> decisions(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return tasks.decisionHistory(sessionId, masterToken);
    }

    @GetMapping("/{sessionId}/schedule/mode")
    public Wire.ScheduleModeView scheduleMode(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return sessions.scheduleMode(sessionId, masterToken);
    }

    @PutMapping("/{sessionId}/schedule/mode")
    public Wire.ScheduleModeView setScheduleMode(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @Valid @RequestBody Wire.ScheduleModeRequest request
    ) {
        return sessions.setScheduleMode(sessionId, masterToken, request.mode());
    }

    @GetMapping("/{sessionId}/benchmark/trials")
    public List<Wire.BenchmarkTrialView> benchmarkTrials(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return tasks.listBenchmarkTrials(sessionId, masterToken);
    }

    @PostMapping("/{sessionId}/benchmark/trials")
    public Wire.BenchmarkTrialView saveBenchmarkTrial(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @Valid @RequestBody Wire.BenchmarkTrialRequest request
    ) {
        return tasks.saveBenchmarkTrial(sessionId, masterToken, request);
    }

    @PostMapping("/{sessionId}/chaos/expire-lease")
    public Wire.ChaosActionView chaosExpireLease(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @Valid @RequestBody Wire.ChaosActionRequest request
    ) {
        return tasks.chaosExpireLease(sessionId, masterToken, request.taskId());
    }

    @PostMapping("/{sessionId}/chaos/slow-worker")
    public Wire.ChaosActionView chaosSlowWorker(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @Valid @RequestBody Wire.ChaosActionRequest request
    ) {
        return tasks.chaosSlowWorker(sessionId, masterToken, request.workerId());
    }

    @PostMapping("/{sessionId}/chaos/speculate")
    public Wire.ChaosActionView chaosSpeculate(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @Valid @RequestBody Wire.ChaosActionRequest request
    ) {
        return tasks.chaosSpeculate(sessionId, masterToken, request.taskId());
    }

    @PostMapping("/{sessionId}/chaos/invalid-result")
    public Wire.ChaosActionView chaosInvalidResult(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @Valid @RequestBody Wire.ChaosActionRequest request
    ) {
        return tasks.chaosInvalidResult(sessionId, masterToken, request.taskId());
    }

    public SessionController(SessionService sessions, TaskService tasks) {
        this.sessions = sessions;
        this.tasks = tasks;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CreatedSessionResponse create(
            @Valid @RequestBody CreateSessionRequest request,
            @RequestHeader(value = "X-User-Token", required = false) String userToken
    ) {
        return sessions.create(request, userToken);
    }

    @GetMapping("/{sessionId}")
    public SessionResponse get(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return sessions.get(sessionId, masterToken);
    }

    @PostMapping("/{sessionId}/start")
    public SessionResponse start(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return sessions.start(sessionId, masterToken);
    }

    @PostMapping("/{sessionId}/pause")
    public SessionResponse pause(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return sessions.pause(sessionId, masterToken);
    }

    @PostMapping("/{sessionId}/resume")
    public SessionResponse resume(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return sessions.resume(sessionId, masterToken);
    }

    @PostMapping("/{sessionId}/complete")
    public SessionResponse complete(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return sessions.complete(sessionId, masterToken);
    }

    @PostMapping("/{sessionId}/stop")
    public SessionResponse stop(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return sessions.stop(sessionId, masterToken);
    }

    @PostMapping("/{sessionId}/join-token")
    public Wire.JoinLinkView rotate(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return sessions.rotate(sessionId, masterToken);
    }

    @PutMapping("/{sessionId}/settings")
    public Wire.SettingsView updateSettings(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @Valid @RequestBody Wire.SettingsRequest request
    ) {
        return sessions.updateSettings(sessionId, masterToken, request);
    }

    @GetMapping("/{sessionId}/schedule")
    public Wire.ScheduleReport schedule(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return tasks.scheduleReport(sessionId, masterToken);
    }

    @GetMapping("/{sessionId}/events")
    public List<Wire.EventView> events(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return tasks.events(sessionId, masterToken);
    }

    @PostMapping("/{sessionId}/recover")
    public Wire.RecoverView recover(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return tasks.recover(sessionId, masterToken);
    }

    @PostMapping("/{sessionId}/test-disconnect")
    public Wire.DisconnectView testDisconnect(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken,
            @Valid @RequestBody Wire.DisconnectRequest request
    ) {
        return tasks.testDisconnect(sessionId, masterToken, request.workerId());
    }
}
