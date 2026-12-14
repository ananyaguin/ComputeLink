package com.computelink.service;

import com.computelink.domain.ImportPackage;
import com.computelink.domain.Job;
import com.computelink.domain.JobAsset;
import com.computelink.domain.JobWorkUnit;
import com.computelink.domain.Session;
import com.computelink.domain.Settings;
import com.computelink.domain.Task;
import com.computelink.dto.Wire;
import com.computelink.repository.ImportPackageRepository;
import com.computelink.repository.JobAssetRepository;
import com.computelink.repository.JobRepository;
import com.computelink.repository.JobWorkUnitRepository;
import com.computelink.repository.TaskRepository;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

/**
 * Versioned ComputeLink project package import.
 * Format: ZIP containing computelink-manifest.json (format=computelink-project, version=1).
 * Never executes uploaded scripts or binaries.
 */
@Service
public class ProjectImportService {

    public static final String FORMAT = "computelink-project";
    public static final int FORMAT_VERSION = 1;
    private static final long MAX_PACKAGE_BYTES = 80L * 1024 * 1024;
    private static final Set<String> WORKLOADS = Set.of(
            "sum_squares", "hash_chain", "monte_carlo_pi", "render_3d", "image_processing", "video_processing", "mandelbrot"
    );
    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {
    };

    private final CoordinatorKit kit;
    private final ImportPackageRepository packages;
    private final JobRepository jobs;
    private final TaskRepository tasks;
    private final JobWorkUnitRepository workUnits;
    private final JobAssetRepository assets;
    private final ObjectMapper json;
    private final Path root;

    public ProjectImportService(
            CoordinatorKit kit,
            ImportPackageRepository packages,
            JobRepository jobs,
            TaskRepository tasks,
            JobWorkUnitRepository workUnits,
            JobAssetRepository assets,
            ObjectMapper json,
            @Value("${computelink.asset-dir:./data/assets}") String assetDir
    ) {
        this.kit = kit;
        this.packages = packages;
        this.jobs = jobs;
        this.tasks = tasks;
        this.workUnits = workUnits;
        this.assets = assets;
        this.json = json;
        this.root = Path.of(assetDir).toAbsolutePath().normalize().resolve("imports");
    }

    @Transactional
    public Wire.ImportPreview upload(String sessionId, String masterToken, MultipartFile file) {
        Session session = kit.requireMaster(sessionId, masterToken);
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "import package ZIP is required");
        }
        if (file.getSize() > MAX_PACKAGE_BYTES) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "import package exceeds the 80MB limit");
        }
        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "could not read import package");
        }
        String packageChecksum = sha256(bytes);
        ParsedPackage parsed = parseAndValidate(bytes);
        LocalDateTime now = kit.now();
        String id = kit.newId();
        Path dir = root.resolve(session.getId()).resolve(id);
        try {
            Files.createDirectories(dir);
            Files.write(dir.resolve("package.zip"), bytes);
            Files.writeString(dir.resolve("manifest.json"), parsed.manifestRaw(), StandardCharsets.UTF_8);
        } catch (IOException exception) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "could not store import package");
        }

        Map<String, Object> preview = new LinkedHashMap<>();
        preview.put("name", parsed.name());
        preview.put("workload", parsed.workload());
        preview.put("total_units", parsed.totalUnits());
        preview.put("previously_completed", parsed.completedUnitIndexes().size());
        preview.put("remaining", parsed.totalUnits() - parsed.completedUnitIndexes().size());
        preview.put("files", parsed.fileNames());
        preview.put("config", parsed.config());
        preview.put("can_continue_automatically", parsed.validationOk());

        ImportPackage row = new ImportPackage();
        row.setId(id);
        row.setSession(session);
        row.setStatus(parsed.validationOk() ? ImportPackage.VALIDATED : ImportPackage.INVALID);
        row.setWorkload(parsed.workload());
        row.setName(parsed.name());
        row.setFormatVersion(parsed.formatVersion());
        row.setManifestJson(parsed.manifestRaw());
        row.setPreviewJson(write(preview));
        row.setStoragePath(dir.toString());
        row.setPackageChecksum(packageChecksum);
        row.setTotalUnits(parsed.totalUnits());
        row.setCompletedUnits(parsed.totalUnits() - parsed.remainingUnitCount());
        row.setRemainingUnits(parsed.remainingUnitCount());
        row.setValidationOk(parsed.validationOk());
        row.setValidationMessage(parsed.validationMessage());
        row.setCreatedAt(now);
        packages.save(row);
        kit.log(session, "import.uploaded", "Import package " + parsed.name() + " validated=" + parsed.validationOk());
        return previewOf(row);
    }

    @Transactional(readOnly = true)
    public Wire.ImportPreview preview(String packageId, String masterToken) {
        ImportPackage row = requirePackage(packageId, masterToken);
        return previewOf(row);
    }

    @Transactional(readOnly = true)
    public List<Wire.ImportPreview> list(String sessionId, String masterToken) {
        kit.requireMaster(sessionId, masterToken);
        return packages.findBySession_IdOrderByCreatedAtDesc(sessionId).stream().map(this::previewOf).toList();
    }

    @Transactional
    public Wire.ImportConfirmView confirm(String packageId, String masterToken) {
        ImportPackage row = requirePackage(packageId, masterToken);
        if (!row.isValidationOk() || ImportPackage.INVALID.equals(row.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "import package failed validation");
        }
        if (ImportPackage.CONFIRMED.equals(row.getStatus()) && row.getConfirmedJobId() != null) {
            return new Wire.ImportConfirmView(row.getId(), row.getConfirmedJobId(), row.getStatus(), "Already confirmed");
        }
        Session session = row.getSession();
        Settings prefs = kit.settings();
        LocalDateTime now = kit.now();
        ParsedPackage parsed = parseAndValidate(readPackageBytes(row));
        if (!parsed.validationOk()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, parsed.validationMessage());
        }
        if (jobs.countBySession_Id(session.getId()) >= CoordinatorKit.MAX_JOBS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "session job limit reached");
        }

        Job job = buildJobShell(session, parsed, prefs, now);
        job.setImportedCompletedUnits(parsed.completedUnitIndexes().size());
        job.setRequireOwnerVerification(true);
        job.setImportPackageId(row.getId());
        job.setPublished(true);
        job.setSummary("Imported project — distributing remaining work only.");
        jobs.save(job);

        Map<String, byte[]> zipFiles = unzip(readPackageBytes(row));
        for (CompletedUnit unit : parsed.completedUnits()) {
            storeImportedUnit(job, unit, zipFiles, now);
        }

        List<int[]> remaining = remainingRanges(parsed);
        if (remaining.size() > prefs.getMaxTasksPerJob()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "remaining work exceeds task limit");
        }
        for (int[] range : remaining) {
            Task task = new Task();
            task.setId(kit.newId());
            task.setJob(job);
            task.setStatus(Task.PENDING);
            task.setAttemptNumber(0);
            task.setStartUnit(range[0]);
            task.setEndUnit(range[1]);
            task.setCreatedAt(now);
            tasks.save(task);
            JobWorkUnit marker = new JobWorkUnit();
            marker.setId(kit.newId());
            marker.setJob(job);
            marker.setUnitIndex(range[0]);
            marker.setUnitEnd(range[1]);
            marker.setStatus(JobWorkUnit.REMAINING);
            marker.setSource(JobWorkUnit.SOURCE_IMPORT);
            marker.setCreatedAt(now);
            marker.setUpdatedAt(now);
            workUnits.save(marker);
        }

        refreshOfficialManifest(job);
        row.setStatus(ImportPackage.CONFIRMED);
        row.setConfirmedJobId(job.getId());
        row.setConfirmedAt(now);
        packages.save(row);
        kit.log(session, "import.confirmed", "Import created job " + job.getId().substring(0, 8)
                + " remaining tasks=" + remaining.size());
        kit.publish(session.getId(), "jobs");
        return new Wire.ImportConfirmView(row.getId(), job.getId(), ImportPackage.CONFIRMED,
                "Distributed job created with " + remaining.size() + " remaining tasks. "
                        + parsed.completedUnitIndexes().size() + " completed units preserved.");
    }

    @Transactional(readOnly = true)
    public Wire.JobProgressBreakdown progress(String jobId, String masterToken) {
        Job job = jobs.findById(jobId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "job not found"));
        kit.requireMaster(job.getSession().getId(), masterToken);
        int imported = (int) workUnits.countByJob_IdAndStatus(jobId, JobWorkUnit.IMPORTED_VERIFIED);
        int accepted = (int) workUnits.countByJob_IdAndStatus(jobId, JobWorkUnit.OWNER_VERIFIED);
        int awaiting = (int) workUnits.countByJob_IdAndStatus(jobId, JobWorkUnit.AWAITING_REVIEW);
        int rejected = (int) workUnits.countByJob_IdAndStatus(jobId, JobWorkUnit.REJECTED);
        int remaining = (int) workUnits.countByJob_IdAndStatus(jobId, JobWorkUnit.REMAINING);
        int inProgress = 0;
        int distributed = 0;
        for (Task task : tasks.findByJob_IdOrderByStartUnitAsc(jobId)) {
            distributed += 1;
            if (Task.ASSIGNED.equals(task.getStatus()) || Task.RUNNING.equals(task.getStatus())) {
                inProgress += 1;
            }
            if (Task.FAILED.equals(task.getStatus())) {
                rejected += 1;
            }
        }
        return new Wire.JobProgressBreakdown(
                jobId,
                imported,
                distributed,
                inProgress,
                awaiting,
                accepted,
                rejected,
                remaining
        );
    }

    private void storeImportedUnit(Job job, CompletedUnit unit, Map<String, byte[]> zipFiles, LocalDateTime now) {
        JobWorkUnit row = new JobWorkUnit();
        row.setId(kit.newId());
        row.setJob(job);
        row.setUnitIndex(unit.start());
        row.setUnitEnd(unit.end());
        row.setStatus(JobWorkUnit.IMPORTED_VERIFIED);
        row.setSource(JobWorkUnit.SOURCE_IMPORT);
        row.setValueU32(unit.value());
        row.setCreatedAt(now);
        row.setUpdatedAt(now);

        if (unit.outputPath() != null && zipFiles.containsKey(unit.outputPath())) {
            byte[] payload = zipFiles.get(unit.outputPath());
            String expected = unit.checksum();
            String actual = sha256(payload);
            if (expected != null && !expected.isBlank() && !expected.equalsIgnoreCase(actual)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "completed output checksum mismatch for unit " + unit.start());
            }
            JobAsset asset = new JobAsset();
            asset.setId(kit.newId());
            asset.setJob(job);
            asset.setSession(job.getSession());
            asset.setKind(JobAsset.OUTPUT_IMAGE);
            asset.setContentType("application/octet-stream");
            asset.setByteSize(payload.length);
            asset.setChecksum(actual);
            asset.setOriginalName(unit.outputPath());
            Path path = root.resolve(job.getSession().getId()).resolve(job.getId()).resolve("unit-" + unit.start() + ".bin");
            try {
                Files.createDirectories(path.getParent());
                Files.write(path, payload);
                // Keep a base64 sidecar for merge/export without re-encoding surprises.
                Files.writeString(path.resolveSibling("unit-" + unit.start() + ".b64"), Base64.getEncoder().encodeToString(payload));
            } catch (IOException exception) {
                throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "could not store imported output");
            }
            asset.setStoragePath(path.toString());
            asset.setCreatedAt(now);
            assets.save(asset);
            row.setChecksum(actual);
            row.setAssetId(asset.getId());
            row.setPayloadRef(path.toString());
        } else {
            row.setChecksum(unit.checksum());
        }
        workUnits.save(row);
    }

    private Job buildJobShell(Session session, ParsedPackage parsed, Settings prefs, LocalDateTime now) {
        String kind = parsed.workload();
        Map<String, Object> config = parsed.config();
        Job job = new Job();
        job.setId(kit.newId());
        job.setSession(session);
        job.setName(kit.cleanName(parsed.name(), "Imported", 60));
        job.setKind(kind);
        job.setStatus(Job.QUEUED);
        job.setCreatedAt(now);
        job.setWorkloadVersion(String.valueOf(parsed.formatVersion()));
        job.setCategory(categoryFor(kind));
        job.setWorkMode("automatic");

        switch (kind) {
            case "sum_squares", "hash_chain", "monte_carlo_pi" -> {
                int total = parsed.totalUnits();
                int chunk = intVal(config, "chunk_size", Math.max(1, total / Math.max(1, parsed.remainingUnitCount())));
                if (chunk > prefs.getMaxChunk()) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "chunk_size exceeds coordinator limit");
                }
                job.setTotalUnits(total);
                job.setChunkSize(chunk);
                job.setSeed(longVal(config, "seed", kit.randomSeed()));
            }
            case "render_3d", "mandelbrot", "image_processing" -> {
                int width = intVal(config, "width", 0);
                int height = intVal(config, "height", 0);
                int tiles = intVal(config, "tiles", parsed.totalUnits());
                if (width < 48 || height < 48 || tiles < 1) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "tiled workloads need width, height, and tiles in config");
                }
                Map<String, Object> params = new LinkedHashMap<>(config);
                params.putIfAbsent("cols", intVal(config, "cols", tiles));
                params.putIfAbsent("rows", intVal(config, "rows", 1));
                job.setParamsJson(write(params));
                job.setTotalUnits(parsed.totalUnits());
                job.setChunkSize(1);
                job.setSeed(intVal(config, "max_iter", intVal(config, "samples", 1)));
            }
            case "video_processing" -> {
                int frames = intVal(config, "frame_count", parsed.totalUnits());
                int perTask = intVal(config, "frames_per_task", 1);
                Map<String, Object> params = new LinkedHashMap<>(config);
                params.put("frame_count", frames);
                params.put("frames_per_task", perTask);
                job.setParamsJson(write(params));
                job.setTotalUnits(frames);
                job.setChunkSize(perTask);
                job.setSeed(0);
            }
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "unsupported workload");
        }
        return job;
    }

    private List<int[]> remainingRanges(ParsedPackage parsed) {
        Set<Integer> completedStarts = new HashSet<>(parsed.completedUnitIndexes());
        List<int[]> ranges = new ArrayList<>();
        String kind = parsed.workload();
        int chunk = intVal(parsed.config(), "chunk_size", 1);
        if ("render_3d".equals(kind) || "mandelbrot".equals(kind) || "image_processing".equals(kind)) {
            for (int i = 0; i < parsed.totalUnits(); i++) {
                if (!completedStarts.contains(i)) {
                    ranges.add(new int[] {i, i + 1});
                }
            }
            return ranges;
        }
        if ("video_processing".equals(kind)) {
            int per = intVal(parsed.config(), "frames_per_task", chunk);
            for (int cursor = 0; cursor < parsed.totalUnits(); cursor += per) {
                if (!completedStarts.contains(cursor)) {
                    ranges.add(new int[] {cursor, Math.min(parsed.totalUnits(), cursor + per)});
                }
            }
            return ranges;
        }
        for (int cursor = 0; cursor < parsed.totalUnits(); cursor += chunk) {
            if (!completedStarts.contains(cursor)) {
                ranges.add(new int[] {cursor, Math.min(parsed.totalUnits(), cursor + chunk)});
            }
        }
        return ranges;
    }

    private void refreshOfficialManifest(Job job) {
        List<Map<String, Object>> units = new ArrayList<>();
        for (JobWorkUnit unit : workUnits.findByJob_IdOrderByUnitIndexAsc(job.getId())) {
            if (!JobWorkUnit.IMPORTED_VERIFIED.equals(unit.getStatus()) && !JobWorkUnit.OWNER_VERIFIED.equals(unit.getStatus())) {
                continue;
            }
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("start", unit.getUnitIndex());
            row.put("end", unit.getUnitEnd());
            row.put("status", unit.getStatus());
            row.put("source", unit.getSource());
            row.put("checksum", unit.getChecksum());
            row.put("value", unit.getValueU32());
            units.add(row);
        }
        Map<String, Object> manifest = new LinkedHashMap<>();
        manifest.put("format", FORMAT);
        manifest.put("version", FORMAT_VERSION);
        manifest.put("job_id", job.getId());
        manifest.put("workload", job.getKind());
        manifest.put("units", units);
        job.setOfficialManifestJson(write(manifest));
        jobs.save(job);
    }

    public void markAwaitingReview(Job job, Task task, String resultId, String submissionId, long value, String checksum) {
        LocalDateTime now = kit.now();
        JobWorkUnit row = workUnits.findByJob_IdAndUnitIndex(job.getId(), task.getStartUnit()).orElse(null);
        if (row == null) {
            row = new JobWorkUnit();
            row.setId(kit.newId());
            row.setJob(job);
            row.setUnitIndex(task.getStartUnit());
            row.setUnitEnd(task.getEndUnit());
            row.setSource(JobWorkUnit.SOURCE_CONTRIBUTOR);
            row.setCreatedAt(now);
        }
        row.setStatus(JobWorkUnit.AWAITING_REVIEW);
        row.setResultId(resultId);
        row.setSubmissionId(submissionId);
        row.setValueU32(value);
        row.setChecksum(checksum);
        row.setUpdatedAt(now);
        workUnits.save(row);
    }

    public void markOwnerVerified(String submissionId) {
        JobWorkUnit row = workUnits.findBySubmissionId(submissionId).orElse(null);
        if (row == null) {
            return;
        }
        row.setStatus(JobWorkUnit.OWNER_VERIFIED);
        row.setUpdatedAt(kit.now());
        workUnits.save(row);
        refreshOfficialManifest(row.getJob());
    }

    public void markRejected(String submissionId) {
        JobWorkUnit row = workUnits.findBySubmissionId(submissionId).orElse(null);
        if (row == null) {
            return;
        }
        row.setStatus(JobWorkUnit.REJECTED);
        row.setUpdatedAt(kit.now());
        workUnits.save(row);
    }

    private ParsedPackage parseAndValidate(byte[] zipBytes) {
        Map<String, byte[]> files = unzip(zipBytes);
        byte[] manifestBytes = files.get("computelink-manifest.json");
        if (manifestBytes == null) {
            manifestBytes = files.get("manifest.json");
        }
        if (manifestBytes == null) {
            return ParsedPackage.invalid("ZIP must contain computelink-manifest.json");
        }
        String raw = new String(manifestBytes, StandardCharsets.UTF_8);
        Map<String, Object> manifest;
        try {
            manifest = json.readValue(raw, MAP);
        } catch (IOException exception) {
            return ParsedPackage.invalid("manifest JSON is not valid");
        }
        String format = str(manifest.get("format"));
        int version = intObj(manifest.get("version"), 0);
        if (!FORMAT.equals(format) || version != FORMAT_VERSION) {
            return ParsedPackage.invalid("unsupported package format; expected computelink-project version 1");
        }
        String workload = str(manifest.get("workload")).toLowerCase(Locale.ROOT);
        if (!WORKLOADS.contains(workload)) {
            return ParsedPackage.invalid("unsupported workload in manifest");
        }
        String name = str(manifest.get("name"));
        if (name.isBlank()) {
            name = "Imported " + workload;
        }
        @SuppressWarnings("unchecked")
        Map<String, Object> config = manifest.get("config") instanceof Map<?, ?> map
                ? (Map<String, Object>) map
                : Map.of();
        int totalUnits = intObj(manifest.get("total_units"), 0);
        if (totalUnits < 1 || totalUnits > 5_000_000) {
            return ParsedPackage.invalid("total_units must be between 1 and 5000000");
        }
        List<CompletedUnit> completed = new ArrayList<>();
        Object completedRaw = manifest.get("completed_units");
        if (completedRaw instanceof List<?> list) {
            for (Object item : list) {
                if (item instanceof Map<?, ?> map) {
                    int start = intObj(map.get("start"), -1);
                    int end = intObj(map.get("end"), start + 1);
                    long value = longObj(map.get("value"), 0);
                    String checksum = str(map.get("checksum"));
                    String output = str(map.get("output"));
                    if (start < 0 || end <= start || end > totalUnits) {
                        return ParsedPackage.invalid("completed unit range is invalid");
                    }
                    if (output != null && !output.isBlank() && !files.containsKey(output)) {
                        return ParsedPackage.invalid("missing completed output file: " + output);
                    }
                    if (checksum != null && !checksum.isBlank() && output != null && files.containsKey(output)) {
                        if (!checksum.equalsIgnoreCase(sha256(files.get(output)))) {
                            return ParsedPackage.invalid("checksum mismatch for " + output);
                        }
                    }
                    completed.add(new CompletedUnit(start, end, value, checksum, output));
                } else if (item instanceof Number number) {
                    int start = number.intValue();
                    if (start < 0 || start >= totalUnits) {
                        return ParsedPackage.invalid("completed unit index out of range");
                    }
                    completed.add(new CompletedUnit(start, start + 1, 0, null, null));
                }
            }
        }
        List<String> names = new ArrayList<>(files.keySet());
        names.sort(String::compareTo);
        List<Integer> indexes = completed.stream().map(CompletedUnit::start).toList();
        int completedSpan = completed.stream().mapToInt(unit -> Math.max(0, unit.end() - unit.start())).sum();
        if (completedSpan <= 0) {
            // index-only entries count as one unit each
            completedSpan = indexes.size();
        }
        if (completedSpan >= totalUnits) {
            return ParsedPackage.invalid("import has no remaining work to distribute");
        }
        int remainingSpan = totalUnits - completedSpan;
        return new ParsedPackage(
                true,
                "Package is valid and can continue automatically.",
                name,
                workload,
                version,
                totalUnits,
                config,
                completed,
                indexes,
                names,
                raw,
                remainingSpan
        );
    }

    private ImportPackage requirePackage(String packageId, String masterToken) {
        ImportPackage row = packages.findById(packageId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "import package not found"));
        kit.requireMaster(row.getSession().getId(), masterToken);
        return row;
    }

    private Wire.ImportPreview previewOf(ImportPackage row) {
        Map<String, Object> preview = readMap(row.getPreviewJson());
        @SuppressWarnings("unchecked")
        List<String> files = preview.get("files") instanceof List<?> list ? (List<String>) list : List.of();
        @SuppressWarnings("unchecked")
        Map<String, Object> config = preview.get("config") instanceof Map<?, ?> map ? (Map<String, Object>) map : Map.of();
        return new Wire.ImportPreview(
                row.getId(),
                row.getName(),
                row.getWorkload(),
                row.getFormatVersion(),
                row.getTotalUnits(),
                row.getCompletedUnits(),
                row.getRemainingUnits(),
                row.isValidationOk(),
                row.getValidationMessage(),
                row.isValidationOk(),
                files,
                config,
                row.getStatus()
        );
    }

    private byte[] readPackageBytes(ImportPackage row) {
        try {
            return Files.readAllBytes(Path.of(row.getStoragePath()).resolve("package.zip"));
        } catch (IOException exception) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "stored import package is missing");
        }
    }

    private Map<String, byte[]> unzip(byte[] bytes) {
        Map<String, byte[]> files = new LinkedHashMap<>();
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(bytes))) {
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                if (entry.isDirectory()) {
                    continue;
                }
                String name = entry.getName();
                if (name.contains("..") || name.startsWith("/") || name.startsWith("\\")) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "unsafe path in ZIP");
                }
                // Strip leading folder if present
                int slash = name.lastIndexOf('/');
                String key = slash >= 0 && !name.endsWith(".json") && name.contains("/")
                        ? name
                        : name.substring(Math.max(name.lastIndexOf('/') + 1, 0)).isEmpty() ? name : name;
                if (name.endsWith("computelink-manifest.json") || name.equals("manifest.json") || name.endsWith("/manifest.json")) {
                    key = name.endsWith("computelink-manifest.json") ? "computelink-manifest.json" : "manifest.json";
                    if (name.endsWith("computelink-manifest.json")) {
                        key = "computelink-manifest.json";
                    }
                }
                if (name.contains("computelink-manifest.json")) {
                    key = "computelink-manifest.json";
                } else if (name.equals("manifest.json") || name.endsWith("/manifest.json")) {
                    key = "manifest.json";
                } else {
                    key = name;
                }
                files.put(key, zip.readAllBytes());
            }
        } catch (IOException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "could not read ZIP package");
        }
        return files;
    }

    private static String categoryFor(String kind) {
        return switch (kind) {
            case "render_3d", "mandelbrot" -> "rendering";
            case "image_processing" -> "image";
            case "video_processing" -> "video";
            default -> "mathematical";
        };
    }

    private String write(Object value) {
        try {
            return json.writeValueAsString(value);
        } catch (IOException exception) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "json encode failed");
        }
    }

    private Map<String, Object> readMap(String raw) {
        if (raw == null || raw.isBlank()) {
            return Map.of();
        }
        try {
            return json.readValue(raw, MAP);
        } catch (IOException exception) {
            return Map.of();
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

    private static String str(Object value) {
        return value == null ? "" : String.valueOf(value).trim();
    }

    private static int intVal(Map<String, Object> map, String key, int fallback) {
        return intObj(map.get(key), fallback);
    }

    private static int intObj(Object value, int fallback) {
        if (value instanceof Number number) {
            return number.intValue();
        }
        if (value instanceof String text && !text.isBlank()) {
            try {
                return Integer.parseInt(text.trim());
            } catch (NumberFormatException ignored) {
                return fallback;
            }
        }
        return fallback;
    }

    private static long longVal(Map<String, Object> map, String key, long fallback) {
        return longObj(map.get(key), fallback);
    }

    private static long longObj(Object value, long fallback) {
        if (value instanceof Number number) {
            return number.longValue();
        }
        return fallback;
    }

    private record CompletedUnit(int start, int end, long value, String checksum, String outputPath) {
    }

    private record ParsedPackage(
            boolean validationOk,
            String validationMessage,
            String name,
            String workload,
            int formatVersion,
            int totalUnits,
            Map<String, Object> config,
            List<CompletedUnit> completedUnits,
            List<Integer> completedUnitIndexes,
            List<String> fileNames,
            String manifestRaw,
            int remainingUnitCount
    ) {
        static ParsedPackage invalid(String message) {
            return new ParsedPackage(false, message, "", "", 0, 0, Map.of(), List.of(), List.of(), List.of(), "{}", 0);
        }
    }
}
