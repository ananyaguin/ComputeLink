package com.computelink.controller;

import com.computelink.compute.TileMath;
import com.jayway.jsonpath.JsonPath;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@EnabledIfEnvironmentVariable(named = "DB_USERNAME", matches = ".+")
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".*")
class ReviewFlowTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void validResultWaitsForOwnerAndApprovalCanBeReopened() throws Exception {
        String[] session = open("review-owner@example.com");
        String jobId = job(session, "{\"name\":\"Chain\",\"kind\":\"hash_chain\",\"total_units\":2,\"chunk_size\":2,\"summary\":\"Check a range.\"}");
        String[] worker = join(session, "review-contributor@example.com", "Ada");
        mockMvc.perform(get("/api/sessions/" + session[0] + "/jobs/" + jobId + "/assessment").header("X-User-Token", worker[0]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.source").value(containsString("does not start this job")));
        mockMvc.perform(post("/api/sessions/" + session[0] + "/jobs/" + jobId + "/accept").header("X-User-Token", worker[0]))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/sessions/" + session[0] + "/jobs/" + jobId + "/start").header("X-User-Token", worker[0]))
                .andExpect(status().isOk());
        String claim = claim(session[0], worker);
        String taskId = JsonPath.read(claim, "$.task.task_id");
        int start = JsonPath.read(claim, "$.task.start");
        int end = JsonPath.read(claim, "$.task.end");
        long seed = ((Number) JsonPath.read(claim, "$.task.seed")).longValue();
        String attempt = JsonPath.read(claim, "$.task.attempt_id");
        String lease = JsonPath.read(claim, "$.task.lease_token");
        long value = TileMath.hashChain(start, end, seed);
        mockMvc.perform(post("/api/tasks/" + taskId + "/result")
                        .header("X-Worker-Id", worker[1])
                        .header("X-Worker-Token", worker[2])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"attempt_id\":\"" + attempt + "\",\"lease_token\":\"" + lease + "\",\"value\":" + value + ",\"elapsed_ms\":5}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true))
                .andExpect(jsonPath("$.status").value("COMPLETED"));
        String listed = mockMvc.perform(get("/api/sessions/" + session[0] + "/submissions").header("X-Master-Token", session[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].status").value("awaiting_review"))
                .andExpect(jsonPath("$[0].task_id").value(taskId))
                .andReturn().getResponse().getContentAsString();
        String submissionId = JsonPath.read(listed, "$[0].id");
        mockMvc.perform(post("/api/submissions/" + submissionId + "/approve")
                        .header("X-User-Token", worker[0])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"note\":\"mine\"}"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/submissions/" + submissionId + "/approve")
                        .header("X-Master-Token", session[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"note\":\"checked\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("approved"));
        mockMvc.perform(post("/api/submissions/" + submissionId + "/reopen")
                        .header("X-Master-Token", session[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"note\":\"look again\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("awaiting_review"))
                .andExpect(jsonPath("$.history", hasSize(2)));
        mockMvc.perform(post("/api/sessions/" + session[0] + "/assistant")
                        .header("X-Master-Token", session[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"question\":\"Which submissions await approval?\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.source").value(containsString("No language model")))
                .andExpect(jsonPath("$.answer").value(containsString("await review")));
    }

    @Test
    void textCorrectionKeepsTheEarlierSubmissionWhenRevised() throws Exception {
        String[] session = open("review-text-owner@example.com");
        String jobId = job(session, "{\"name\":\"Passage\",\"kind\":\"text_review\",\"publish\":true,\"summary\":\"Fix the sentence.\",\"source_text\":\"Ths is wrong.\\n\\nAnother line.\"}");
        String[] worker = join(session, "review-text@example.com", "Ned");
        mockMvc.perform(post("/api/sessions/" + session[0] + "/jobs/" + jobId + "/accept").header("X-User-Token", worker[0]))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/sessions/" + session[0] + "/jobs/" + jobId + "/start").header("X-User-Token", worker[0]))
                .andExpect(status().isOk());
        String claim = claim(session[0], worker);
        String taskId = JsonPath.read(claim, "$.task.task_id");
        String attempt = JsonPath.read(claim, "$.task.attempt_id");
        String lease = JsonPath.read(claim, "$.task.lease_token");
        mockMvc.perform(post("/api/tasks/" + taskId + "/draft")
                        .header("X-Worker-Id", worker[1])
                        .header("X-Worker-Token", worker[2])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"body\":\"This is wrong.\",\"attempt_id\":\"" + attempt + "\",\"lease_token\":\"" + lease + "\"}"))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/tasks/" + taskId + "/text")
                        .header("X-Worker-Id", worker[1])
                        .header("X-Worker-Token", worker[2])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"body\":\"This is wrong.\",\"attempt_id\":\"" + attempt + "\",\"lease_token\":\"" + lease + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reason").value(containsString("not an approval")));
        String listed = mockMvc.perform(get("/api/sessions/" + session[0] + "/submissions").header("X-User-Token", worker[0]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].status").value("awaiting_review"))
                .andReturn().getResponse().getContentAsString();
        String submissionId = JsonPath.read(listed, "$[0].id");
        mockMvc.perform(get("/api/sessions/" + session[0] + "/submissions").header("X-User-Token", join(session, "review-other@example.com", "Other")[0]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
        mockMvc.perform(post("/api/submissions/" + submissionId + "/revise")
                        .header("X-Master-Token", session[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"note\":\"Check the spelling again.\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("revision_requested"));
        String again = claim(session[0], worker);
        String nextAttempt = JsonPath.read(again, "$.task.attempt_id");
        String nextLease = JsonPath.read(again, "$.task.lease_token");
        mockMvc.perform(post("/api/tasks/" + taskId + "/text")
                        .header("X-Worker-Id", worker[1])
                        .header("X-Worker-Token", worker[2])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"body\":\"This is right.\",\"attempt_id\":\"" + nextAttempt + "\",\"lease_token\":\"" + nextLease + "\"}"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/sessions/" + session[0] + "/submissions").header("X-Master-Token", session[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(2)));
    }

    private String[] open(String email) throws Exception {
        String owner = register(email, "Owner");
        String created = mockMvc.perform(post("/api/sessions")
                        .header("X-User-Token", owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Review lab\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String sessionId = JsonPath.read(created, "$.session.id");
        String master = JsonPath.read(created, "$.master_token");
        String joinUrl = JsonPath.read(created, "$.join_url");
        String invitation = URLDecoder.decode(joinUrl.substring(joinUrl.lastIndexOf('/') + 1), StandardCharsets.UTF_8);
        mockMvc.perform(post("/api/sessions/" + sessionId + "/start").header("X-Master-Token", master))
                .andExpect(status().isOk());
        return new String[] {sessionId, master, invitation};
    }

    private String job(String[] session, String body) throws Exception {
        return JsonPath.read(mockMvc.perform(post("/api/sessions/" + session[0] + "/jobs")
                        .header("X-Master-Token", session[1])
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(), "$.id");
    }

    private String[] join(String[] session, String email, String name) throws Exception {
        String token = register(email, name);
        String joined = mockMvc.perform(post("/api/sessions/" + session[0] + "/join")
                        .header("X-User-Token", token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + session[2] + "\",\"display_name\":\"" + name + "\",\"device_type\":\"desktop\",\"consent\":true,\"hardware_concurrency\":4}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return new String[] {token, JsonPath.read(joined, "$.worker_id"), JsonPath.read(joined, "$.worker_token")};
    }

    private String claim(String sessionId, String[] worker) throws Exception {
        return mockMvc.perform(post("/api/sessions/" + sessionId + "/tasks/claim")
                        .header("X-Worker-Id", worker[1])
                        .header("X-Worker-Token", worker[2]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.task.task_id").isNotEmpty())
                .andReturn().getResponse().getContentAsString();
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
