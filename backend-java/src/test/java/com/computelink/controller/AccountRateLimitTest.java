package com.computelink.controller;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = "computelink.account-rate-limit=2")
@AutoConfigureMockMvc
@EnabledIfEnvironmentVariable(named = "DB_USERNAME", matches = ".+")
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".*")
class AccountRateLimitTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void thirdAccountPostInTheWindowIsRejected() throws Exception {
        String body = "{\"email\":\"nobody-rate@example.com\",\"password\":\"nope1234\"}";
        String caller = "rate-" + java.util.UUID.randomUUID();
        for (int attempt = 0; attempt < 2; attempt++) {
            mockMvc.perform(post("/api/accounts/login")
                            .header("X-Forwarded-For", caller)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(body))
                    .andExpect(status().isUnauthorized());
        }
        mockMvc.perform(post("/api/accounts/login")
                        .header("X-Forwarded-For", caller)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.detail").value("too many account attempts"));
    }
}
