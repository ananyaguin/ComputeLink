package com.computelink.controller;

import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@EnabledIfEnvironmentVariable(named = "DB_USERNAME", matches = ".+")
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".*")
class DurabilityTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    void aCommittedSessionIsReadableAfterItsTransactionEnds() throws Exception {
        String sessionId = null;
        try {
            MvcResult created = mockMvc.perform(post("/api/sessions")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"name\":\"Durable\"}"))
                    .andExpect(status().isCreated())
                    .andReturn();
            String body = created.getResponse().getContentAsString();
            sessionId = JsonPath.read(body, "$.session.id");
            String master = JsonPath.read(body, "$.master_token");
            MvcResult loaded = mockMvc.perform(get("/api/sessions/" + sessionId).header("X-Master-Token", master))
                    .andExpect(status().isOk())
                    .andReturn();
            assertEquals(sessionId, JsonPath.read(loaded.getResponse().getContentAsString(), "$.id"));
            Integer stored = jdbc.queryForObject("SELECT COUNT(*) FROM sessions WHERE id = ?", Integer.class, sessionId);
            assertEquals(1, stored);
        } finally {
            if (sessionId != null) {
                jdbc.update("DELETE FROM event_logs WHERE session_id = ?", sessionId);
                jdbc.update("DELETE FROM sessions WHERE id = ?", sessionId);
            }
        }
    }
}
