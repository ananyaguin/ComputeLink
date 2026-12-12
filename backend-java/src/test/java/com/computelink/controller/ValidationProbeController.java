package com.computelink.controller;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Loaded only by the web-slice test. It is not part of the running coordinator.
 */
@RestController
class ValidationProbeController {

    @PostMapping("/api/probe")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void probe(@Valid @RequestBody ProbeRequest request) {
    }

    record ProbeRequest(@NotBlank String name) {
    }
}
