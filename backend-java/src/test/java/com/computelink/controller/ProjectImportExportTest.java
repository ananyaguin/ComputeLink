package com.computelink.controller;

import com.jayway.jsonpath.JsonPath;
import java.io.ByteArrayOutputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@EnabledIfEnvironmentVariable(named = "DB_USERNAME", matches = ".+")
@EnabledIfEnvironmentVariable(named = "DB_PASSWORD", matches = ".*")
class ProjectImportExportTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void importsMathPackageCreatesOnlyRemainingTasksAndExportsVerifiedUnits() throws Exception {
        String[] session = open();
        byte[] zip = packageZip("""
                {
                  "format": "computelink-project",
                  "version": 1,
                  "name": "Partial Pi",
                  "workload": "monte_carlo_pi",
                  "total_units": 1000,
                  "config": {"chunk_size": 250},
                  "completed_units": [
                    {"start": 0, "end": 250, "value": 196},
                    {"start": 250, "end": 500, "value": 201}
                  ]
                }
                """);
        String preview = mockMvc.perform(multipart("/api/sessions/" + session[0] + "/imports")
                        .file(new MockMultipartFile("file", "partial.zip", "application/zip", zip))
                        .header("X-Master-Token", session[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.validation_ok").value(true))
                .andExpect(jsonPath("$.previously_completed").value(500))
                .andExpect(jsonPath("$.remaining").value(500))
                .andReturn().getResponse().getContentAsString();
        String packageId = JsonPath.read(preview, "$.package_id");
        String confirmed = mockMvc.perform(post("/api/imports/" + packageId + "/confirm")
                        .header("X-Master-Token", session[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.job_id").isString())
                .andReturn().getResponse().getContentAsString();
        String jobId = JsonPath.read(confirmed, "$.job_id");
        mockMvc.perform(get("/api/jobs/" + jobId + "/progress-breakdown").header("X-Master-Token", session[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.imported_completed").value(2))
                .andExpect(jsonPath("$.remaining").value(2));
        mockMvc.perform(get("/api/jobs/" + jobId + "/export").header("X-Master-Token", session[1]))
                .andExpect(status().isOk());
    }

    @Test
    void rejectsInvalidChecksumAndUnauthorizedImport() throws Exception {
        String[] session = open();
        byte[] bad = packageZip("""
                {
                  "format": "computelink-project",
                  "version": 1,
                  "name": "Bad",
                  "workload": "render_3d",
                  "total_units": 4,
                  "config": {"width": 64, "height": 64, "tiles": 4, "cols": 2, "rows": 2},
                  "completed_units": [
                    {"start": 0, "end": 1, "value": 1, "output": "outputs/unit-0.bin", "checksum": "deadbeef"}
                  ]
                }
                """, "outputs/unit-0.bin", new byte[] {1, 2, 3, 4});
        mockMvc.perform(multipart("/api/sessions/" + session[0] + "/imports")
                        .file(new MockMultipartFile("file", "bad.zip", "application/zip", bad))
                        .header("X-Master-Token", session[1]))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.validation_ok").value(false));
        mockMvc.perform(multipart("/api/sessions/" + session[0] + "/imports")
                        .file(new MockMultipartFile("file", "x.zip", "application/zip", bad))
                        .header("X-Master-Token", "not-a-token"))
                .andExpect(status().isUnauthorized());
    }

    private String[] open() throws Exception {
        String created = mockMvc.perform(post("/api/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Import Lab\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String sessionId = JsonPath.read(created, "$.session.id");
        String master = JsonPath.read(created, "$.master_token");
        String joinUrl = JsonPath.read(created, "$.join_url");
        String joinToken = URLDecoder.decode(joinUrl.substring(joinUrl.lastIndexOf('/') + 1), StandardCharsets.UTF_8);
        mockMvc.perform(post("/api/sessions/" + sessionId + "/start").header("X-Master-Token", master))
                .andExpect(status().isOk());
        return new String[] {sessionId, master, joinToken};
    }

    private static byte[] packageZip(String manifest) throws Exception {
        return packageZip(manifest, null, null);
    }

    private static byte[] packageZip(String manifest, String extraPath, byte[] extraBytes) throws Exception {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(buffer)) {
            zip.putNextEntry(new ZipEntry("computelink-manifest.json"));
            zip.write(manifest.getBytes(StandardCharsets.UTF_8));
            zip.closeEntry();
            if (extraPath != null && extraBytes != null) {
                zip.putNextEntry(new ZipEntry(extraPath));
                zip.write(extraBytes);
                zip.closeEntry();
            }
        }
        return buffer.toByteArray();
    }
}
