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

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@EnabledIfEnvironmentVariable(named = "DB_USERNAME", matches = ".+")
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".*")
class SumSquaresFlowTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void verifiesTheClosedFormRejectsABadCheckpointAndASecondSubmit() throws Exception {
        String created = mockMvc.perform(post("/api/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Squares\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String sessionId = JsonPath.read(created, "$.session.id");
        String master = JsonPath.read(created, "$.master_token");
        String joinUrl = JsonPath.read(created, "$.join_url");
        String joinToken = URLDecoder.decode(joinUrl.substring(joinUrl.lastIndexOf('/') + 1), StandardCharsets.UTF_8);
        mockMvc.perform(post("/api/sessions/" + sessionId + "/start").header("X-Master-Token", master))
                .andExpect(status().isOk());
        String joined = mockMvc.perform(post("/api/sessions/" + sessionId + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"token\":\"" + joinToken + "\",\"display_name\":\"Ada\",\"device_type\":\"desktop\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String workerId = JsonPath.read(joined, "$.worker_id");
        String workerToken = JsonPath.read(joined, "$.worker_token");
        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs")
                        .header("X-Master-Token", master)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"squares\",\"kind\":\"sum_squares\",\"total_units\":6,\"chunk_size\":6}"))
                .andExpect(status().isOk());
        GrantSupport.startAll(mockMvc, sessionId, workerId, workerToken);
        String claim = mockMvc.perform(post("/api/sessions/" + sessionId + "/tasks/claim")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.task.kind").value("sum_squares"))
                .andReturn().getResponse().getContentAsString();
        String taskId = JsonPath.read(claim, "$.task.task_id");
        String attemptId = JsonPath.read(claim, "$.task.attempt_id");
        String lease = JsonPath.read(claim, "$.task.lease_token");
        long prefix = TileMath.sumSquares(0, 3);
        mockMvc.perform(post("/api/tasks/" + taskId + "/checkpoint")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"attempt_id\":\"" + attemptId + "\",\"lease_token\":\"" + lease + "\",\"step\":3,\"sum\":1}"))
                .andExpect(status().isConflict());
        mockMvc.perform(post("/api/tasks/" + taskId + "/checkpoint")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"attempt_id\":\"" + attemptId + "\",\"lease_token\":\"" + lease + "\",\"step\":3,\"sum\":" + prefix + "}"))
                .andExpect(status().isOk());
        long value = TileMath.mask32(TileMath.sumSquares(0, 6));
        String resultBody = "{\"attempt_id\":\"" + attemptId + "\",\"lease_token\":\"" + lease + "\",\"value\":" + value + ",\"elapsed_ms\":4}";
        mockMvc.perform(post("/api/tasks/" + taskId + "/result")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(resultBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true));
        mockMvc.perform(post("/api/tasks/" + taskId + "/result")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(resultBody))
                .andExpect(status().isConflict());
        mockMvc.perform(post("/api/sessions/" + sessionId + "/schedule/train").header("X-Master-Token", master))
                .andExpect(status().isConflict());
    }
}
