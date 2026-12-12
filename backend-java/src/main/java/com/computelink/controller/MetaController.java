package com.computelink.controller;

import com.computelink.dto.Wire;
import com.computelink.service.SessionService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class MetaController {

    private final SessionService sessions;

    public MetaController(SessionService sessions) {
        this.sessions = sessions;
    }

    @GetMapping("/api/config")
    public Wire.ConfigView config() {
        return sessions.config();
    }

    @GetMapping("/api/settings")
    public Wire.SettingsView settings() {
        return sessions.settings();
    }
}