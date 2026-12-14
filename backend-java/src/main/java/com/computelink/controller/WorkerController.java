package com.computelink.controller;

import com.computelink.dto.Wire;
import com.computelink.service.WorkerService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class WorkerController {

    private final WorkerService workers;

    public WorkerController(WorkerService workers) {
        this.workers = workers;
    }

    @GetMapping("/api/invitations/{token}")
    public Wire.JoinInfo invitation(@PathVariable String token) {
        return workers.invitation(token);
    }

    @GetMapping("/api/invitations/{token}/membership")
    public Wire.MembershipView membership(
            @PathVariable String token,
            @RequestHeader(value = "X-User-Token", required = false) String userToken
    ) {
        return workers.membership(token, userToken);
    }

    @GetMapping("/api/sessions/{sessionId}/join-info")
    public Wire.JoinInfo joinInfo(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Join-Token", required = false) String joinToken
    ) {
        return workers.joinInfo(sessionId, joinToken);
    }

    @PostMapping("/api/sessions/{sessionId}/reconnect")
    public Wire.JoinResult reconnect(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-User-Token", required = false) String userToken,
            @Valid @RequestBody Wire.ReconnectRequest request
    ) {
        return workers.reconnect(sessionId, request.token(), userToken);
    }

    @PostMapping("/api/sessions/{sessionId}/join")
    public Wire.JoinResult join(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-User-Token", required = false) String userToken,
            @Valid @RequestBody Wire.JoinRequest request
    ) {
        return workers.join(sessionId, request, userToken);
    }

    @GetMapping("/api/sessions/{sessionId}/participants")
    public List<Wire.ParticipantView> participants(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return workers.participants(sessionId, masterToken);
    }

    @PostMapping("/api/sessions/{sessionId}/participants/{userId}/remove")
    public Wire.ParticipantView removeParticipant(
            @PathVariable String sessionId,
            @PathVariable String userId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return workers.removeParticipant(sessionId, masterToken, userId);
    }

    @GetMapping("/api/sessions/{sessionId}/workers")
    public List<Wire.WorkerView> list(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return workers.list(sessionId, masterToken);
    }

    @PostMapping("/api/workers/{workerId}/heartbeat")
    public Wire.HeartbeatView heartbeat(
            @PathVariable String workerId,
            @RequestHeader(value = "X-Worker-Token", required = false) String workerToken
    ) {
        return workers.heartbeat(workerId, workerToken);
    }

    @PostMapping("/api/workers/{workerId}/capabilities")
    public Wire.WorkerView capabilities(
            @PathVariable String workerId,
            @RequestHeader(value = "X-Worker-Token", required = false) String workerToken,
            @Valid @RequestBody Wire.CapabilityRequest request
    ) {
        return workers.capabilities(workerId, workerToken, request);
    }

    @PostMapping("/api/workers/{workerId}/pause")
    public Wire.WorkerView pause(
            @PathVariable String workerId,
            @RequestHeader(value = "X-Worker-Token", required = false) String workerToken
    ) {
        return workers.pause(workerId, workerToken);
    }

    @PostMapping("/api/workers/{workerId}/resume")
    public Wire.WorkerView resume(
            @PathVariable String workerId,
            @RequestHeader(value = "X-Worker-Token", required = false) String workerToken
    ) {
        return workers.resume(workerId, workerToken);
    }

    @PostMapping("/api/workers/{workerId}/leave")
    public Wire.WorkerView leave(
            @PathVariable String workerId,
            @RequestHeader(value = "X-Worker-Token", required = false) String workerToken
    ) {
        return workers.leave(workerId, workerToken);
    }
}
