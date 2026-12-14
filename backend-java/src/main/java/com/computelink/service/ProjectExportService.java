package com.computelink.service;

import com.computelink.domain.Job;
import com.computelink.domain.JobAsset;
import com.computelink.domain.JobWorkUnit;
import com.computelink.domain.TaskResult;
import com.computelink.repository.JobAssetRepository;
import com.computelink.repository.JobRepository;
import com.computelink.repository.JobWorkUnitRepository;
import com.computelink.repository.TaskResultRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Builds a computelink-project v1 ZIP from owner-verified and imported-verified work only.
 * Never includes tokens, passwords, or server secrets.
 */
@Service
public class ProjectExportService {

    private final CoordinatorKit kit;
    private final JobRepository jobs;
    private final JobWorkUnitRepository workUnits;
    private final JobAssetRepository assets;
    private final TaskResultRepository results;
    private final ObjectMapper json;

    public ProjectExportService(
            CoordinatorKit kit,
            JobRepository jobs,
            JobWorkUnitRepository workUnits,
            JobAssetRepository assets,
            TaskResultRepository results,
            ObjectMapper json
    ) {
        this.kit = kit;
        this.jobs = jobs;
        this.workUnits = workUnits;
        this.assets = assets;
        this.results = results;
        this.json = json;
    }

    @Transactional(readOnly = true)
    public byte[] exportJob(String jobId, String masterToken) {
        Job job = jobs.findById(jobId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "job not found"));
        kit.requireMaster(job.getSession().getId(), masterToken);

        List<Map<String, Object>> completed = new ArrayList<>();
        Map<String, byte[]> outputs = new LinkedHashMap<>();

        for (JobWorkUnit unit : workUnits.findByJob_IdOrderByUnitIndexAsc(job.getId())) {
            if (!JobWorkUnit.IMPORTED_VERIFIED.equals(unit.getStatus()) && !JobWorkUnit.OWNER_VERIFIED.equals(unit.getStatus())) {
                continue;
            }
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("start", unit.getUnitIndex());
            row.put("end", unit.getUnitEnd());
            row.put("value", unit.getValueU32() == null ? 0 : unit.getValueU32());
            if (unit.getChecksum() != null) {
                row.put("checksum", unit.getChecksum());
            }
            byte[] payload = loadUnitPayload(unit, job);
            if (payload != null) {
                String path = "outputs/unit-" + unit.getUnitIndex() + ".bin";
                outputs.put(path, payload);
                row.put("output", path);
                row.put("checksum", sha256(payload));
            }
            completed.add(row);
        }

        // Also include Java-validated completed tasks that the owner has approved via work units.
        // For non-import jobs without work units, export owner-approved submissions only already covered above.
        // Fall back: if no work units exist, export completed task results as "submitted but unofficial" is NOT allowed.
        // Only verified units go into completed_units.

        Map<String, Object> config = readParams(job);
        if (job.getChunkSize() > 0) {
            config.put("chunk_size", job.getChunkSize());
        }
        if (job.getSeed() != 0) {
            config.put("seed", job.getSeed());
        }

        Map<String, Object> manifest = new LinkedHashMap<>();
        manifest.put("format", ProjectImportService.FORMAT);
        manifest.put("version", ProjectImportService.FORMAT_VERSION);
        manifest.put("name", job.getName());
        manifest.put("workload", job.getKind());
        manifest.put("workload_version", job.getWorkloadVersion());
        manifest.put("total_units", job.getTotalUnits());
        manifest.put("config", config);
        manifest.put("completed_units", completed);
        manifest.put("remaining_hint", Math.max(0, job.getTotalUnits() - completed.size()));
        manifest.put("notes", "Only owner-verified and imported-verified units are included. Auth tokens are never exported.");

        for (JobAsset asset : assets.findByJob_IdOrderByCreatedAtAsc(job.getId())) {
            if (JobAsset.INPUT_IMAGE.equals(asset.getKind()) || JobAsset.INPUT_VIDEO.equals(asset.getKind())) {
                try {
                    byte[] bytes = Files.readAllBytes(Path.of(asset.getStoragePath()));
                    outputs.put("inputs/" + asset.getOriginalName(), bytes);
                } catch (IOException ignored) {
                    // skip missing input
                }
            }
        }

        try (ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                ZipOutputStream zip = new ZipOutputStream(buffer)) {
            zip.putNextEntry(new ZipEntry("computelink-manifest.json"));
            zip.write(json.writeValueAsBytes(manifest));
            zip.closeEntry();
            for (Map.Entry<String, byte[]> entry : outputs.entrySet()) {
                zip.putNextEntry(new ZipEntry(entry.getKey()));
                zip.write(entry.getValue());
                zip.closeEntry();
            }
            zip.finish();
            kit.log(job.getSession(), "export.created", "Exported job " + job.getId().substring(0, 8)
                    + " with " + completed.size() + " verified units");
            return buffer.toByteArray();
        } catch (IOException exception) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "could not build export package");
        }
    }

    private byte[] loadUnitPayload(JobWorkUnit unit, Job job) {
        if (unit.getPayloadRef() != null) {
            try {
                Path path = Path.of(unit.getPayloadRef());
                if (Files.exists(path)) {
                    return Files.readAllBytes(path);
                }
            } catch (IOException ignored) {
                // fall through
            }
        }
        if (unit.getResultId() != null) {
            TaskResult result = results.findById(unit.getResultId()).orElse(null);
            if (result != null && result.getPayload() != null && !result.getPayload().isBlank()) {
                try {
                    return Base64.getDecoder().decode(result.getPayload());
                } catch (IllegalArgumentException ignored) {
                    return result.getPayload().getBytes(StandardCharsets.UTF_8);
                }
            }
        }
        if (unit.getAssetId() != null) {
            JobAsset asset = assets.findById(unit.getAssetId()).orElse(null);
            if (asset != null) {
                try {
                    return Files.readAllBytes(Path.of(asset.getStoragePath()));
                } catch (IOException ignored) {
                    return null;
                }
            }
        }
        // Math workloads may only have numeric values — no binary payload.
        return null;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> readParams(Job job) {
        if (job.getParamsJson() == null || job.getParamsJson().isBlank()) {
            return new LinkedHashMap<>();
        }
        try {
            return json.readValue(job.getParamsJson(), Map.class);
        } catch (IOException exception) {
            return new LinkedHashMap<>();
        }
    }

    private static String sha256(byte[] bytes) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(bytes);
            StringBuilder out = new StringBuilder(hash.length * 2);
            for (byte value : hash) {
                out.append(String.format("%02x", value));
            }
            return out.toString();
        } catch (Exception exception) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "checksum failed");
        }
    }
}
