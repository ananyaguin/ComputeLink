package com.computelink.service;

import com.computelink.dto.HealthResponse;
import org.springframework.stereotype.Service;

@Service
public class HealthService {

    public HealthResponse status() {
        return new HealthResponse(true);
    }
}
