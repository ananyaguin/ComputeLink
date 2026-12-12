package com.computelink.dto;

public record CreatedSessionResponse(
        SessionResponse session,
        String masterToken,
        String joinUrl,
        String lanIp,
        String joinTokenExpiresAt
) {
}
