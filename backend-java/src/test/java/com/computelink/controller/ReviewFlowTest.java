package com.computelink.controller;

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
    void validatedResultsAwaitOwnerApprovalAndHumanReviewWorks() throws Exception {
        String owner = register("owner-review@example.com", "Owner");
        String created = mockMvc.perform(post("/api/sessions")
                        .header("X-User-Token", owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Review lab\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String sessionId = JsonPath.read(created, "$.session.id");
        String master = JsonPath.read(created, "$.master_token");
        String invitation = URLDecoder.decode(((String) JsonPath.read(created, "$.join_url")).replaceAll(".*/", ""), StandardCharsets.UTF_8);
        mockMvc.perform(post("/api/sessions/" + sessionId + "/start").header("X-Master-Token", master)).andExpect(status().isOk());
        String job = mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs")
                        .header("X-Master-Token", master)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"notes\",\"kind\":\"record_review\",\"records\":[\"alpha record\",\"beta record\"],\"summary\":\"Fix typos.\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.work_mode").value("human"))
                .andExpect(jsonPath("$.task_count").value(2))
                .andReturn().getResponse().getContentAsString();
        String jobId = JsonPath.read(job, "$.id");
        mockMvc.perform(post("/api/jobs/" + jobId + "/publish").header("X-Master-Token", master)).andExpect(status().isOk());

        String contributor = register("worker-review@example.com", "Bea");
        String joined = mockMvc.perform(post("/api/sessions/" + sessionId + "/join")
                        .header("X-User-Token", contributor)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + invitation + "\",\"display_name\":\"Bea\",\"device_type\":\"desktop\",\"consent\":true}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String workerId = JsonPath.read(joined, "$.worker_id");
        String workerToken = JsonPath.read(joined, "$.worker_token");
        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs/" + jobId + "/accept").header("X-User-Token", contributor)).andExpect(status().isOk());
        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs/" + jobId + "/start").header("X-User-Token", contributor)).andExpect(status().isOk());
        String claim = mockMvc.perform(post("/api/sessions/" + sessionId + "/tasks/claim")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.task.kind").value("record_review"))
                .andExpect(jsonPath("$.task.input_text").value("alpha record"))
                .andReturn().getResponse().getContentAsString();
        String taskId = JsonPath.read(claim, "$.task.task_id");
        String attemptId = JsonPath.read(claim, "$.task.attempt_id");
        String lease = JsonPath.read(claim, "$.task.lease_token");
        mockMvc.perform(post("/api/tasks/" + taskId + "/draft")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"alpha record fixed\"}"))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/tasks/" + taskId + "/result")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"attempt_id\":\"" + attemptId + "\",\"lease_token\":\"" + lease + "\",\"text\":\"alpha record fixed\",\"elapsed_ms\":12,\"notes\":\"typo fixed\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true));
        String queue = mockMvc.perform(get("/api/sessions/" + sessionId + "/submissions?status=awaiting_owner_review")
                        .header("X-Master-Token", master))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].review_status").value("awaiting_owner_review"))
                .andReturn().getResponse().getContentAsString();
        String submissionId = JsonPath.read(queue, "$[0].id");
        mockMvc.perform(post("/api/submissions/" + submissionId + "/review")
                        .header("X-Master-Token", master)
                        .header("X-User-Token", owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"approve\",\"note\":\"Looks good.\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.review_status").value("approved"));
        mockMvc.perform(post("/api/sessions/" + sessionId + "/assistant")
                        .header("X-Master-Token", master)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"question\":\"Which submissions await approval?\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mode").value("rule-based"))
                .andExpect(jsonPath("$.answer").value(containsString("await")));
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
