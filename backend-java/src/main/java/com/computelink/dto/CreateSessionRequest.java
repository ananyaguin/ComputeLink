package com.computelink.dto;

import jakarta.validation.constraints.Size;

public record CreateSessionRequest(
        @Size(max = 60, message = "must be at most 60 characters") String name,
        @Size(max = 160, message = "must be at most 160 characters") String description
) {
}
