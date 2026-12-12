package com.computelink.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public final class AccountDtos {

    private AccountDtos() {
    }

    public record RegisterRequest(
            @NotBlank @Size(max = 254) String email,
            @NotBlank @Size(max = 72) String password,
            @Size(max = 40) String displayName
    ) {
    }

    public record LoginRequest(
            @NotBlank @Size(max = 254) String email,
            @NotBlank @Size(max = 72) String password
    ) {
    }

    public record UserView(String id, String email, String displayName) {
    }

    public record AuthView(UserView user, String token, String expiresAt) {
    }
}
