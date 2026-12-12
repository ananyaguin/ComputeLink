package com.computelink.controller;

import com.computelink.domain.Session;
import com.computelink.repository.EventLogRepository;
import com.computelink.repository.SessionRepository;
import com.jayway.jsonpath.JsonPath;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@EnabledIfEnvironmentVariable(named = "DB_USERNAME", matches = ".+")
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".*")
class SessionApiTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private SessionRepository sessions;

    @Autowired
    private EventLogRepository events;

    @Test
    void createsStartsStopsAndReloadsASession() throws Exception {
        MvcResult created = mockMvc.perform(post("/api/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Lab session\",\"description\":\"bench\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.session.status").value("created"))
                .andExpect(jsonPath("$.session.name").value("Lab session"))
                .andExpect(jsonPath("$.session.description").value("bench"))
                .andExpect(jsonPath("$.session.started_at").value(nullValue()))
                .andExpect(jsonPath("$.session.stopped_at").value(nullValue()))
                .andExpect(jsonPath("$.session.connected_workers").value(0))
                .andExpect(jsonPath("$.session.job_count").value(0))
                .andExpect(jsonPath("$.session.task_counts.PENDING").value(0))
                .andExpect(jsonPath("$.master_token").isNotEmpty())
                .andExpect(jsonPath("$.join_url").isNotEmpty())
                .andExpect(jsonPath("$.lan_ip").isNotEmpty())
                .andReturn();

        String body = created.getResponse().getContentAsString();
        String id = JsonPath.read(body, "$.session.id");
        String masterToken = JsonPath.read(body, "$.master_token");
        String joinUrl = JsonPath.read(body, "$.join_url");
        String joinToken = joinUrl.substring(joinUrl.indexOf("token=") + "token=".length());

        Session stored = sessions.findById(id).orElseThrow();
        assertEquals(Session.CREATED, stored.getStatus());
        assertEquals("Lab session", stored.getName());
        assertEquals("bench", stored.getDescription());
        assertNull(stored.getStartedAt());
        assertEquals(sha256(masterToken), stored.getMasterTokenHash());
        assertEquals(sha256(joinToken), stored.getJoinTokenHash());
        assertNotEquals(masterToken, stored.getMasterTokenHash());
        assertTrue(joinUrl.contains("/join/" + id + "?token="));
        assertEquals("session.created", events.findBySession_IdOrderByIdDesc(id, PageRequest.of(0, 1)).get(0).getKind());

        mockMvc.perform(get("/api/sessions/" + id).header("X-Master-Token", masterToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id))
                .andExpect(jsonPath("$.status").value("created"));

        String startedAt = JsonPath.read(
                mockMvc.perform(post("/api/sessions/" + id + "/start").header("X-Master-Token", masterToken))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.status").value("active"))
                        .andExpect(jsonPath("$.started_at").isNotEmpty())
                        .andExpect(jsonPath("$.stopped_at").value(nullValue()))
                        .andReturn().getResponse().getContentAsString(),
                "$.started_at"
        );
        assertEquals(Session.ACTIVE, sessions.findById(id).orElseThrow().getStatus());

        mockMvc.perform(post("/api/sessions/" + id + "/start").header("X-Master-Token", masterToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("active"))
                .andExpect(jsonPath("$.started_at").value(startedAt));

        mockMvc.perform(post("/api/sessions/" + id + "/stop").header("X-Master-Token", masterToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("stopped"))
                .andExpect(jsonPath("$.stopped_at").isNotEmpty());
        assertEquals(Session.STOPPED, sessions.findById(id).orElseThrow().getStatus());

        mockMvc.perform(post("/api/sessions/" + id + "/stop").header("X-Master-Token", masterToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("stopped"));

        mockMvc.perform(post("/api/sessions/" + id + "/start").header("X-Master-Token", masterToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("active"))
                .andExpect(jsonPath("$.started_at").value(startedAt))
                .andExpect(jsonPath("$.stopped_at").value(nullValue()));
        Session restarted = sessions.findById(id).orElseThrow();
        assertEquals(Session.ACTIVE, restarted.getStatus());
        assertNull(restarted.getStoppedAt());
    }

    @Test
    void rejectsInvalidIdsMissingSessionsAndBadTokens() throws Exception {
        mockMvc.perform(get("/api/sessions/not-an-id").header("X-Master-Token", "token"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("invalid session id"));

        mockMvc.perform(get("/api/sessions/0123456789abcdef0123456789abcdef").header("X-Master-Token", "token"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.message").value("invalid master token"));

        String body = mockMvc.perform(post("/api/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"token check\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String id = JsonPath.read(body, "$.session.id");

        mockMvc.perform(get("/api/sessions/" + id).header("X-Master-Token", "wrong-token"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.message").value("invalid master token"));
        mockMvc.perform(post("/api/sessions/" + id + "/start"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void rejectsAnOversizedNameAndDefaultsABlankName() throws Exception {
        mockMvc.perform(post("/api/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"" + "n".repeat(61) + "\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("name: must be at most 60 characters"));

        mockMvc.perform(post("/api/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"   \",\"description\":\"\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.session.name").value("ComputeLink session"))
                .andExpect(jsonPath("$.session.description").value(""));
    }

    private static String sha256(String token) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
        return HexFormat.of().formatHex(digest);
    }
}
