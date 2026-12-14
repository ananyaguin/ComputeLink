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
class MonteCarloFlowTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void acceptsSeededHitsAndRejectsAWrongValueOnASeparateClaim() throws Exception {
        String created = mockMvc.perform(post("/api/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Pi\"}"))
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
                        .content("{\"name\":\"pi-bad\",\"kind\":\"monte_carlo_pi\",\"total_units\":500,\"chunk_size\":500}"))
                .andExpect(status().isOk());
        GrantSupport.startAll(mockMvc, sessionId, workerId, workerToken);
        String badClaim = mockMvc.perform(post("/api/sessions/" + sessionId + "/tasks/claim")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        mockMvc.perform(post("/api/tasks/" + JsonPath.read(badClaim, "$.task.task_id") + "/result")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"attempt_id\":\"" + JsonPath.read(badClaim, "$.task.attempt_id")
                                + "\",\"lease_token\":\"" + JsonPath.read(badClaim, "$.task.lease_token")
                                + "\",\"value\":0,\"elapsed_ms\":2}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(false));

        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs")
                        .header("X-Master-Token", master)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"pi-good\",\"kind\":\"monte_carlo_pi\",\"total_units\":1000,\"chunk_size\":1000}"))
                .andExpect(status().isOk());
        GrantSupport.startAll(mockMvc, sessionId, workerId, workerToken);
        String claim = mockMvc.perform(post("/api/sessions/" + sessionId + "/tasks/claim")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        int start = ((Number) JsonPath.read(claim, "$.task.start")).intValue();
        int end = ((Number) JsonPath.read(claim, "$.task.end")).intValue();
        long seed = ((Number) JsonPath.read(claim, "$.task.seed")).longValue();
        long hits = TileMath.monteCarloHits(start, end, seed);
        mockMvc.perform(post("/api/tasks/" + JsonPath.read(claim, "$.task.task_id") + "/result")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"attempt_id\":\"" + JsonPath.read(claim, "$.task.attempt_id")
                                + "\",\"lease_token\":\"" + JsonPath.read(claim, "$.task.lease_token")
                                + "\",\"value\":" + hits + ",\"elapsed_ms\":4}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true));
    }
}
