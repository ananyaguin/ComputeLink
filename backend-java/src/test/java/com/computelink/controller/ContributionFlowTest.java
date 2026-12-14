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
import static org.hamcrest.Matchers.hasItem;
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
class ContributionFlowTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void joiningDoesNotClaimUntilTheAccountAcceptsAndStarts() throws Exception {
        String owner = register("owner-jobs@example.com", "Owner");
        String created = mockMvc.perform(post("/api/sessions")
                        .header("X-User-Token", owner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Lab\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String sessionId = JsonPath.read(created, "$.session.id");
        String master = JsonPath.read(created, "$.master_token");
        String joinUrl = JsonPath.read(created, "$.join_url");
        String invitation = URLDecoder.decode(joinUrl.substring(joinUrl.lastIndexOf('/') + 1), StandardCharsets.UTF_8);
        mockMvc.perform(post("/api/sessions/" + sessionId + "/start").header("X-Master-Token", master))
                .andExpect(status().isOk());
        String project = mockMvc.perform(post("/api/sessions/" + sessionId + "/projects")
                        .header("X-Master-Token", master)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Checksum study\",\"description\":\"Confirm a numeric range.\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String projectId = JsonPath.read(project, "$.id");

        mockMvc.perform(get("/api/invitations/" + invitation + "/offers"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));

        String draft = mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs")
                        .header("X-Master-Token", master)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Quiet draft\",\"kind\":\"hash_chain\",\"total_units\":2,\"chunk_size\":1,\"publish\":false,\"project_id\":\"" + projectId + "\",\"summary\":\"Check a short range.\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("draft"))
                .andExpect(jsonPath("$.published").value(false))
                .andReturn().getResponse().getContentAsString();
        String jobId = JsonPath.read(draft, "$.id");
        mockMvc.perform(get("/api/invitations/" + invitation + "/offers"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));

        mockMvc.perform(post("/api/jobs/" + jobId + "/publish").header("X-Master-Token", master))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.published").value(true))
                .andExpect(jsonPath("$.project_name").value("Checksum study"));
        mockMvc.perform(get("/api/invitations/" + invitation + "/offers"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].job_name").value("Quiet draft"))
                .andExpect(jsonPath("$[0].calculates").value(containsString("checksum")))
                .andExpect(jsonPath("$[0].accepted").value(false))
                .andExpect(jsonPath("$[0].contributing").value(false));

        String contributor = register("contributor-jobs@example.com", "Bea");
        String joined = mockMvc.perform(post("/api/sessions/" + sessionId + "/join")
                        .header("X-User-Token", contributor)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + invitation + "\",\"display_name\":\"Bea\",\"device_type\":\"mobile\",\"consent\":true,\"hardware_concurrency\":4}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String workerId = JsonPath.read(joined, "$.worker_id");
        String workerToken = JsonPath.read(joined, "$.worker_token");

        mockMvc.perform(post("/api/sessions/" + sessionId + "/tasks/claim")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.task").value(nullValue()));

        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs/" + jobId + "/start")
                        .header("X-User-Token", contributor))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value("Accept this job before starting."));
        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs/" + jobId + "/accept")
                        .header("X-User-Token", contributor))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accepted").value(true))
                .andExpect(jsonPath("$.contributing").value(false));
        mockMvc.perform(post("/api/sessions/" + sessionId + "/tasks/claim")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.task").value(nullValue()));

        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs/" + jobId + "/start")
                        .header("X-User-Token", contributor))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.contributing").value(true));
        String claim = mockMvc.perform(post("/api/sessions/" + sessionId + "/tasks/claim")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.task.job_id").value(jobId))
                .andReturn().getResponse().getContentAsString();
        String taskId = JsonPath.read(claim, "$.task.task_id");

        mockMvc.perform(get("/api/workers/" + workerId + "/work").header("X-Worker-Token", "wrong"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/workers/" + workerId + "/work").header("X-Worker-Token", workerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].task_id").value(taskId))
                .andExpect(jsonPath("$[0].attempt_number").value(1));

        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs/" + jobId + "/stop")
                        .header("X-User-Token", contributor))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.contributing").value(false));

        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs")
                        .header("X-Master-Token", master)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Render\",\"kind\":\"render_3d\",\"width\":96,\"height\":64,\"tiles\":4,\"samples\":1,\"scene\":\"default\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.kind").value("render_3d"))
                .andExpect(jsonPath("$.task_count").value(4));

        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs")
                        .header("X-Master-Token", master)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Sim\",\"kind\":\"simulation\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value(containsString("execution adapter")));

        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs")
                        .header("X-Master-Token", master)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Heavy\",\"kind\":\"hash_chain\",\"total_units\":2,\"chunk_size\":2,\"min_cores\":32}"))
                .andExpect(status().isOk());
        GrantSupport.startAll(mockMvc, sessionId, workerId, workerToken);
        mockMvc.perform(get("/api/sessions/" + sessionId + "/offers").header("X-User-Token", contributor))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.job_name == 'Heavy')].eligible").value(hasItem(false)))
                .andExpect(jsonPath("$[?(@.job_name == 'Heavy')].eligibility").value(hasItem(containsString("logical processors"))));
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
