package com.computelink.controller;

import com.computelink.domain.Session;
import com.computelink.repository.SessionRepository;
import com.jayway.jsonpath.JsonPath;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@EnabledIfEnvironmentVariable(named = "DB_USERNAME", matches = ".+")
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".*")
class MembershipRestoreTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private SessionRepository sessions;

    @Test
    void activeMemberReconnectsTheSameWorkerAndLeaveRequiresANewJoin() throws Exception {
        String owner = register("owner-restore@example.com", "Owner");
        String contributor = register("contributor-restore@example.com", "Contributor");
        String created = mockMvc.perform(post("/api/sessions")
                        .header("X-User-Token", owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Restore\",\"description\":\"work\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String sessionId = JsonPath.read(created, "$.session.id");
        String master = JsonPath.read(created, "$.master_token");
        String joinUrl = JsonPath.read(created, "$.join_url");
        String invitation = joinUrl.substring(joinUrl.lastIndexOf('/') + 1);

        mockMvc.perform(get("/api/invitations/" + invitation + "/membership").header("X-User-Token", contributor))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.membership").value("none"));

        String joined = join(sessionId, invitation, contributor, "Ada");
        String workerId = JsonPath.read(joined, "$.worker_id");
        String workerToken = JsonPath.read(joined, "$.worker_token");

        mockMvc.perform(post("/api/sessions/" + sessionId + "/join")
                        .header("X-User-Token", contributor)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(joinBody(invitation, "Ada")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value("You are already a participant in this session."));
        mockMvc.perform(get("/api/sessions/" + sessionId + "/workers").header("X-Master-Token", master))
                .andExpect(jsonPath("$.length()").value(1));
        mockMvc.perform(get("/api/sessions/" + sessionId + "/participants").header("X-Master-Token", master))
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[1].removed_at").value(nullValue()));

        mockMvc.perform(get("/api/invitations/" + invitation + "/membership").header("X-User-Token", contributor))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.membership").value("active"))
                .andExpect(jsonPath("$.worker_id").value(workerId));

        String restored = mockMvc.perform(post("/api/sessions/" + sessionId + "/reconnect")
                        .header("X-User-Token", contributor)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + invitation + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.worker_id").value(workerId))
                .andReturn().getResponse().getContentAsString();
        String rotated = JsonPath.read(restored, "$.worker_token");
        mockMvc.perform(get("/api/sessions/" + sessionId + "/workers").header("X-Master-Token", master))
                .andExpect(jsonPath("$.length()").value(1));
        mockMvc.perform(post("/api/workers/" + workerId + "/heartbeat").header("X-Worker-Token", workerToken))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/workers/" + workerId + "/heartbeat").header("X-Worker-Token", rotated))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("online"));

        mockMvc.perform(post("/api/sessions/" + sessionId + "/test-disconnect")
                        .header("X-Master-Token", master)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"worker_id\":\"" + workerId + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("offline"));
        mockMvc.perform(get("/api/invitations/" + invitation + "/membership").header("X-User-Token", contributor))
                .andExpect(jsonPath("$.membership").value("active"))
                .andExpect(jsonPath("$.worker_id").value(workerId));
        mockMvc.perform(post("/api/workers/" + workerId + "/heartbeat").header("X-Worker-Token", rotated))
                .andExpect(jsonPath("$.status").value("online"));

        mockMvc.perform(post("/api/workers/" + workerId + "/leave").header("X-Worker-Token", rotated))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("left"));
        mockMvc.perform(get("/api/invitations/" + invitation + "/membership").header("X-User-Token", contributor))
                .andExpect(jsonPath("$.membership").value("left"));
        mockMvc.perform(post("/api/sessions/" + sessionId + "/reconnect")
                        .header("X-User-Token", contributor)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + invitation + "\"}"))
                .andExpect(status().isConflict());

        String rejoined = join(sessionId, invitation, contributor, "Ada");
        String secondWorker = JsonPath.read(rejoined, "$.worker_id");
        org.junit.jupiter.api.Assertions.assertNotEquals(workerId, secondWorker);
        mockMvc.perform(get("/api/sessions/" + sessionId + "/participants").header("X-Master-Token", master))
                .andExpect(jsonPath("$.length()").value(2));
        mockMvc.perform(get("/api/sessions/" + sessionId + "/workers").header("X-Master-Token", master))
                .andExpect(jsonPath("$.length()").value(2));
        mockMvc.perform(get("/api/invitations/" + invitation + "/membership").header("X-User-Token", contributor))
                .andExpect(jsonPath("$.membership").value("active"))
                .andExpect(jsonPath("$.worker_id").value(secondWorker));
    }

    @Test
    void expiredAndRevokedInvitationsAreRejected() throws Exception {
        String owner = register("owner-expire@example.com", "Owner");
        String contributor = register("contributor-expire@example.com", "Contributor");
        String created = mockMvc.perform(post("/api/sessions")
                        .header("X-User-Token", owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Expire\",\"description\":\"work\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String sessionId = JsonPath.read(created, "$.session.id");
        String master = JsonPath.read(created, "$.master_token");
        String joinUrl = JsonPath.read(created, "$.join_url");
        String invitation = joinUrl.substring(joinUrl.lastIndexOf('/') + 1);

        Session stored = sessions.findById(sessionId).orElseThrow();
        stored.setJoinTokenExpiresAt(LocalDateTime.now(ZoneOffset.UTC).minusMinutes(1));
        sessions.saveAndFlush(stored);
        mockMvc.perform(get("/api/invitations/" + invitation + "/membership").header("X-User-Token", contributor))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.detail").value("This invitation has expired."));

        stored.setJoinTokenExpiresAt(LocalDateTime.now(ZoneOffset.UTC).plusHours(2));
        sessions.saveAndFlush(stored);
        String rotated = mockMvc.perform(post("/api/sessions/" + sessionId + "/join-token").header("X-Master-Token", master))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String fresh = JsonPath.read(rotated, "$.join_url");
        fresh = fresh.substring(fresh.lastIndexOf('/') + 1);
        mockMvc.perform(get("/api/invitations/" + invitation + "/membership").header("X-User-Token", contributor))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/invitations/" + fresh + "/membership").header("X-User-Token", contributor))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.membership").value("none"));
    }

    private String join(String sessionId, String invitation, String userToken, String name) throws Exception {
        return mockMvc.perform(post("/api/sessions/" + sessionId + "/join")
                        .header("X-User-Token", userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(joinBody(invitation, name)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
    }

    private static String joinBody(String invitation, String name) {
        return "{\"token\":\"" + invitation + "\",\"display_name\":\"" + name + "\",\"device_type\":\"mobile\",\"consent\":true,\"contribution_limit\":1}";
    }

    private String register(String email, String name) throws Exception {
        String body = mockMvc.perform(post("/api/accounts")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"password\":\"password1\",\"display_name\":\"" + name + "\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return JsonPath.read(body, "$.token");
    }
}
