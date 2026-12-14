package com.computelink.controller;

import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

final class GrantSupport {

    private GrantSupport() {
    }

    static void startAll(MockMvc mockMvc, String sessionId, String workerId, String workerToken) throws Exception {
        mockMvc.perform(post("/api/sessions/" + sessionId + "/contribution")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken))
                .andExpect(status().isOk());
    }
}
