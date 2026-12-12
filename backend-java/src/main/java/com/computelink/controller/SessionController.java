package com.computelink.controller;

import com.computelink.dto.CreateSessionRequest;
import com.computelink.dto.CreatedSessionResponse;
import com.computelink.dto.SessionResponse;
import com.computelink.service.SessionService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/sessions")
public class SessionController {

    private final SessionService sessions;

    public SessionController(SessionService sessions) {
        this.sessions = sessions;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CreatedSessionResponse create(@Valid @RequestBody CreateSessionRequest request) {
        return sessions.create(request);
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

    @PostMapping("/{sessionId}/stop")
    public SessionResponse stop(
            @PathVariable String sessionId,
            @RequestHeader(value = "X-Master-Token", required = false) String masterToken
    ) {
        return sessions.stop(sessionId, masterToken);
    }
}
