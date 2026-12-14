package com.computelink.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jayway.jsonpath.JsonPath;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.hamcrest.Matchers;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = "computelink.scheduler=rule")
@AutoConfigureMockMvc
@Transactional
@EnabledIfEnvironmentVariable(named = "DB_USERNAME", matches = ".+")
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".*")
class RuleClaimTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper json;

    @Test
    void aSlowBenchmarkSelectsTheSmallestRangeAndTheReportStaysLocal() throws Exception {
        MvcResult created = mockMvc.perform(post("/api/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Rule\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        String body = created.getResponse().getContentAsString();
        String sessionId = JsonPath.read(body, "$.session.id");
        String master = JsonPath.read(body, "$.master_token");
        String joinUrl = JsonPath.read(body, "$.join_url");
        String joinToken = URLDecoder.decode(joinUrl.substring(joinUrl.lastIndexOf('/') + 1), StandardCharsets.UTF_8);
        mockMvc.perform(post("/api/sessions/" + sessionId + "/start").header("X-Master-Token", master))
                .andExpect(status().isOk());
        MvcResult joined = mockMvc.perform(post("/api/sessions/" + sessionId + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("token", joinToken, "display_name", "Ada", "device_type", "desktop"))))
                .andExpect(status().isOk())
                .andReturn();
        String workerId = JsonPath.read(joined.getResponse().getContentAsString(), "$.worker_id");
        String workerToken = JsonPath.read(joined.getResponse().getContentAsString(), "$.worker_token");
        mockMvc.perform(post("/api/workers/" + workerId + "/capabilities")
                        .header("X-Worker-Token", workerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"benchmark_ms\":500,\"gpu_available\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.gpu_available").value(true));
        mockMvc.perform(post("/api/sessions/" + sessionId + "/jobs")
                        .header("X-Master-Token", master)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"ranges\",\"kind\":\"hash_chain\",\"total_units\":3,\"chunk_size\":1}"))
                .andExpect(status().isOk());
        GrantSupport.startAll(mockMvc, sessionId, workerId, workerToken);
        mockMvc.perform(post("/api/sessions/" + sessionId + "/tasks/claim")
                        .header("X-Worker-Id", workerId)
                        .header("X-Worker-Token", workerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.task.task_id").isNotEmpty());
        mockMvc.perform(get("/api/sessions/" + sessionId + "/events").header("X-Master-Token", master))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.kind == 'task.assigned')].message").value(Matchers.hasItem(Matchers.containsString("strategy=rule"))))
                .andExpect(jsonPath("$[?(@.kind == 'task.assigned')].message").value(Matchers.hasItem(Matchers.containsString("smallest range"))));
        mockMvc.perform(get("/api/sessions/" + sessionId + "/schedule").header("X-Master-Token", master))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.scheduler").value("rule"))
                .andExpect(jsonPath("$.tasks").value(3))
                .andExpect(jsonPath("$.note").value(Matchers.containsString("not a speedup")));
        mockMvc.perform(get("/api/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.scheduler").value("rule"))
                .andExpect(jsonPath("$.backend_port").value(8080));
        mockMvc.perform(get("/actuator/metrics"))
                .andExpect(status().isOk());
    }
}
