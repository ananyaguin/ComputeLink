package com.computelink.controller;

import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@EnabledIfEnvironmentVariable(named = "DB_USERNAME", matches = ".+")
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".*")
class AccountApiTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void registersLogsInAndRejectsDuplicatesAndWeakPasswords() throws Exception {
        mockMvc.perform(post("/api/accounts")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"not-an-email\",\"password\":\"password1\",\"display_name\":\"Ada\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value("enter a valid email address"));
        mockMvc.perform(post("/api/accounts")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"ada@example.com\",\"password\":\"short\",\"display_name\":\"Ada\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value("use at least 8 characters with a letter and a digit"));

        String body = mockMvc.perform(post("/api/accounts")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"Ada@Example.com\",\"password\":\"password1\",\"display_name\":\"Ada\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.user.email").value("ada@example.com"))
                .andExpect(jsonPath("$.user.display_name").value("Ada"))
                .andExpect(jsonPath("$.token").isNotEmpty())
                .andExpect(jsonPath("$.password_hash").doesNotExist())
                .andReturn().getResponse().getContentAsString();
        String token = JsonPath.read(body, "$.token");
        mockMvc.perform(post("/api/accounts")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"ada@example.com\",\"password\":\"password1\",\"display_name\":\"Ada\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value("an account with that email already exists"));
        mockMvc.perform(post("/api/accounts/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"ada@example.com\",\"password\":\"wrongpass1\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.detail").value("invalid email or password"));
        mockMvc.perform(get("/api/accounts/me").header("X-User-Token", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value("ada@example.com"));
        mockMvc.perform(get("/api/accounts/me").header("X-User-Token", "invitation-token-is-not-a-login"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/accounts/logout").header("X-User-Token", token))
                .andExpect(status().isNoContent());
        mockMvc.perform(get("/api/accounts/me").header("X-User-Token", token))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void ownerAndContributorStayInTheirOwnRoles() throws Exception {
        String ownerToken = register("owner@example.com", "Owner");
        String contributorToken = register("contributor@example.com", "Contributor");
        String created = mockMvc.perform(post("/api/sessions")
                        .header("X-User-Token", ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Owned\",\"description\":\"work\",\"max_participants\":1}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String sessionId = JsonPath.read(created, "$.session.id");
        String masterToken = JsonPath.read(created, "$.master_token");
        String joinUrl = JsonPath.read(created, "$.join_url");
        String invitation = joinUrl.substring(joinUrl.lastIndexOf('/') + 1);
        mockMvc.perform(get("/api/accounts/me").header("X-User-Token", invitation))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/sessions/" + sessionId).header("X-User-Token", ownerToken))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/accounts/sessions").header("X-User-Token", ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].role").value("OWNER"))
                .andExpect(jsonPath("$[0].status").value("created"));

        mockMvc.perform(post("/api/sessions/" + sessionId + "/join")
                        .header("X-User-Token", contributorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + invitation + "\",\"display_name\":\"Bea\",\"device_type\":\"desktop\",\"contribution_limit\":1}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value("Participation consent is required."));

        String joined = mockMvc.perform(post("/api/sessions/" + sessionId + "/join")
                        .header("X-User-Token", contributorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + invitation + "\",\"display_name\":\"Bea\",\"device_type\":\"desktop\",\"consent\":true,\"contribution_limit\":1}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.worker_token").isNotEmpty())
                .andReturn().getResponse().getContentAsString();
        String workerToken = JsonPath.read(joined, "$.worker_token");
        mockMvc.perform(get("/api/sessions/" + sessionId).header("X-Worker-Token", workerToken))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/sessions/" + sessionId + "/join")
                        .header("X-User-Token", contributorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + invitation + "\",\"display_name\":\"Bea\",\"consent\":true}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value("You are already a participant in this session."));
        mockMvc.perform(post("/api/workers/" + JsonPath.read(joined, "$.worker_id") + "/leave")
                        .header("X-Worker-Token", workerToken))
                .andExpect(status().isOk());
        joined = mockMvc.perform(post("/api/sessions/" + sessionId + "/join")
                        .header("X-User-Token", contributorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + invitation + "\",\"display_name\":\"Bea\",\"device_type\":\"desktop\",\"consent\":true,\"contribution_limit\":1}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        workerToken = JsonPath.read(joined, "$.worker_token");
        String workerId = JsonPath.read(joined, "$.worker_id");

        String otherToken = register("other@example.com", "Other");
        mockMvc.perform(post("/api/sessions/" + sessionId + "/join")
                        .header("X-User-Token", otherToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + invitation + "\",\"display_name\":\"Cam\",\"consent\":true}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value("session participant limit reached"));

        mockMvc.perform(post("/api/sessions/" + sessionId + "/start").header("X-Master-Token", masterToken))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/sessions/" + sessionId + "/pause").header("X-Master-Token", masterToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("paused"));
        mockMvc.perform(post("/api/sessions/" + sessionId + "/tasks/claim")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value("session is not active"));
        mockMvc.perform(post("/api/sessions/" + sessionId + "/resume").header("X-Master-Token", masterToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("active"));
        mockMvc.perform(post("/api/sessions/" + sessionId + "/complete").header("X-Master-Token", masterToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("completed"));
        mockMvc.perform(get("/api/invitations/" + invitation))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value("This session is completed and is not accepting contributors."));

        String contributorId = JsonPath.read(
                mockMvc.perform(get("/api/accounts/me").header("X-User-Token", contributorToken)).andReturn().getResponse().getContentAsString(),
                "$.id"
        );
        mockMvc.perform(post("/api/sessions/" + sessionId + "/participants/" + contributorId + "/remove")
                        .header("X-User-Token", contributorToken))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/sessions/" + sessionId + "/start").header("X-Master-Token", masterToken))
                .andExpect(status().isConflict());
        mockMvc.perform(post("/api/sessions/" + sessionId + "/participants/" + contributorId + "/remove")
                        .header("X-Master-Token", masterToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.removed_at").isNotEmpty());
        mockMvc.perform(post("/api/sessions/" + sessionId + "/join")
                        .header("X-User-Token", contributorToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + invitation + "\",\"display_name\":\"Bea\",\"consent\":true}"))
                .andExpect(status().isConflict());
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
