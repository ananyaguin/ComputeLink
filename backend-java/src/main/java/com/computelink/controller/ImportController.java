package com.computelink.controller;

import com.computelink.dto.Wire;
import com.computelink.service.ProjectExportService;
import com.computelink.service.ProjectImportService;
import java.util.List;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
public class ImportController {

    private final ProjectImportService imports;
    private final ProjectExportService exports;

    public ImportController(ProjectImportService imports, ProjectExportService exports) {
        this.imports = imports;
        this.exports = exports;
    }

    @PostMapping(value = "/api/sessions/{sessionId}/imports", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Wire.ImportPreview upload(
            @PathVariable String sessionId,
            @RequestHeader("X-Master-Token") String masterToken,
            @RequestParam("file") MultipartFile file
    ) {
        return imports.upload(sessionId, masterToken, file);
    }

    @GetMapping("/api/sessions/{sessionId}/imports")
    public List<Wire.ImportPreview> list(
            @PathVariable String sessionId,
            @RequestHeader("X-Master-Token") String masterToken
    ) {
        return imports.list(sessionId, masterToken);
    }

    @GetMapping("/api/imports/{packageId}")
    public Wire.ImportPreview preview(
            @PathVariable String packageId,
            @RequestHeader("X-Master-Token") String masterToken
    ) {
        return imports.preview(packageId, masterToken);
    }

    @PostMapping("/api/imports/{packageId}/confirm")
    public Wire.ImportConfirmView confirm(
            @PathVariable String packageId,
            @RequestHeader("X-Master-Token") String masterToken
    ) {
        return imports.confirm(packageId, masterToken);
    }

    @GetMapping("/api/jobs/{jobId}/progress-breakdown")
    public Wire.JobProgressBreakdown progress(
            @PathVariable String jobId,
            @RequestHeader("X-Master-Token") String masterToken
    ) {
        return imports.progress(jobId, masterToken);
    }

    @GetMapping("/api/jobs/{jobId}/export")
    public ResponseEntity<byte[]> export(
            @PathVariable String jobId,
            @RequestHeader("X-Master-Token") String masterToken
    ) {
        byte[] zip = exports.exportJob(jobId, masterToken);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"computelink-export-" + jobId.substring(0, 8) + ".zip\"")
                .contentType(MediaType.parseMediaType("application/zip"))
                .body(zip);
    }
}
