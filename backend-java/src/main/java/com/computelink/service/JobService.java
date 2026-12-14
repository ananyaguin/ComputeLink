package com.computelink.service;

import com.computelink.compute.ImageOps;
import com.computelink.compute.RenderMath;
import com.computelink.compute.TileMath;
import com.computelink.domain.Job;
import com.computelink.domain.JobAsset;
import com.computelink.domain.JobWorkUnit;
import com.computelink.domain.Project;
import com.computelink.domain.Session;
import com.computelink.domain.Settings;
import com.computelink.domain.Task;
import com.computelink.dto.Wire;
import com.computelink.repository.JobRepository;
import com.computelink.repository.JobWorkUnitRepository;
import com.computelink.repository.ProjectRepository;
import com.computelink.repository.TaskRepository;
import com.computelink.repository.TaskResultRepository;
import com.computelink.workload.Workloads;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.awt.image.BufferedImage;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class JobService {

    private static final Set<String> KINDS = Set.of(
            "hash_chain",
            "mandelbrot",
            "sum_squares",
            "monte_carlo_pi",
            "record_review",
            "render_3d",
            "image_processing",
            "video_processing"
    );
    private static final Set<String> QUALITIES = Set.of("draft", "standard", "fine");
    private static final Set<String> VIDEO_OPS = Set.of("grayscale", "resize_half", "extract_frames");
    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {
    };

    private final CoordinatorKit kit;
    private final JobRepository jobs;
    private final ProjectRepository projects;
    private final TaskRepository tasks;
    private final TaskResultRepository results;
    private final JobWorkUnitRepository workUnits;
    private final AssetService assets;
    private final ObjectMapper json;

    public JobService(
            CoordinatorKit kit,
            JobRepository jobs,
            ProjectRepository projects,
            TaskRepository tasks,
            TaskResultRepository results,
            JobWorkUnitRepository workUnits,
            AssetService assets,
            ObjectMapper json
    ) {
        this.kit = kit;
        this.jobs = jobs;
        this.projects = projects;
        this.tasks = tasks;
        this.results = results;
        this.workUnits = workUnits;
        this.assets = assets;
        this.json = json;
    }

    @Transactional
    public Wire.JobView create(String sessionId, String masterToken, Wire.JobRequest request) {
        Session session = kit.requireMaster(sessionId, masterToken);
        if (Session.STOPPED.equals(session.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "session is stopped");
        }
        String kind = request.kind() == null || request.kind().isBlank() ? "hash_chain" : request.kind();
        if (Workloads.find(kind) != null && Workloads.requireExecutable(kind) == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, Workloads.ADAPTER_MISSING);
        }
        if (!KINDS.contains(kind)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "unsupported job kind");
        }
        if (request.quality() != null && !QUALITIES.contains(request.quality())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "unsupported rendering quality");
        }
        if (jobs.countBySession_Id(session.getId()) >= CoordinatorKit.MAX_JOBS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "session job limit reached");
        }
        Settings prefs = kit.settings();
        LocalDateTime now = kit.now();
        Job job = switch (kind) {
            case "mandelbrot" -> mandelbrot(session, request, prefs, now);
            case "sum_squares" -> sumSquares(session, request, prefs, now);
            case "hash_chain" -> hashChain(session, request, prefs, now);
            case "monte_carlo_pi" -> monteCarloPi(session, request, prefs, now);
            case "record_review" -> recordReview(session, request, prefs, now);
            case "render_3d" -> render3d(session, request, prefs, now);
            case "image_processing" -> imageProcessing(session, request, prefs, now);
            case "video_processing" -> videoProcessing(session, request, prefs, now);
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "unsupported job kind");
        };
        kit.publish(session.getId(), "jobs");
        return view(job);
    }

    @Transactional(readOnly = true)
    public List<Wire.JobView> list(String sessionId, String masterToken) {
        kit.requireMaster(sessionId, masterToken);
        return jobs.findBySession_IdOrderByCreatedAtDesc(sessionId).stream().map(this::view).toList();
    }

    @Transactional(readOnly = true)
    public Wire.JobView get(String jobId, String masterToken) {
        Job job = requireJob(jobId);
        kit.requireMaster(job.getSession().getId(), masterToken);
        return view(job);
    }

    @Transactional(readOnly = true)
    public List<Wire.TileView> tiles(String jobId, String masterToken) {
        Job job = requireJob(jobId);
        kit.requireMaster(job.getSession().getId(), masterToken);
        Map<String, Object> params = readMap(job.getParamsJson());
        if (params == null) {
            return List.of();
        }
        boolean tiled = "mandelbrot".equals(job.getKind())
                || "render_3d".equals(job.getKind())
                || "image_processing".equals(job.getKind());
        if (!tiled) {
            return List.of();
        }
        int cols = number(params, "cols");
        int rows = number(params, "rows");
        int width = number(params, "width");
        int height = number(params, "height");
        List<Wire.TileView> tiles = new ArrayList<>();
        for (Task task : tasks.findByJob_IdOrderByStartUnitAsc(job.getId())) {
            if (!Task.COMPLETED.equals(task.getStatus()) || task.getResultId() == null) {
                continue;
            }
            var result = results.findById(task.getResultId());
            if (result.isEmpty() || !result.get().isValid() || result.get().getPayload() == null) {
                continue;
            }
            int[] rect = TileMath.tileRect(task.getStartUnit(), cols, rows, width, height);
            String workerId = task.getAssignedWorker() == null ? null : task.getAssignedWorker().getId();
            tiles.add(new Wire.TileView(task.getStartUnit(), rect[0], rect[1], rect[2], rect[3], result.get().getPayload(), workerId));
        }
        return tiles;
    }

    public Wire.JobView view(Job job) {
        Map<String, Integer> counts = new LinkedHashMap<>();
        for (Task task : tasks.findByJob_IdOrderByStartUnitAsc(job.getId())) {
            counts.merge(task.getStatus(), 1, Integer::sum);
        }
        int total = counts.values().stream().mapToInt(Integer::intValue).sum();
        int pending = counts.getOrDefault(Task.PENDING, 0);
        int assigned = counts.getOrDefault(Task.ASSIGNED, 0) + counts.getOrDefault(Task.RUNNING, 0);
        int official = (int) workUnits.countByJob_IdAndStatus(job.getId(), JobWorkUnit.OWNER_VERIFIED)
                + (int) workUnits.countByJob_IdAndStatus(job.getId(), JobWorkUnit.IMPORTED_VERIFIED);
        int awaiting = (int) workUnits.countByJob_IdAndStatus(job.getId(), JobWorkUnit.AWAITING_REVIEW);
        return new Wire.JobView(
                job.getId(),
                job.getSession().getId(),
                job.getName(),
                job.getKind(),
                job.getStatus(),
                job.getTotalUnits(),
                job.getChunkSize(),
                job.getSeed(),
                readMap(job.getParamsJson()),
                total,
                counts.getOrDefault(Task.COMPLETED, 0),
                counts.getOrDefault(Task.FAILED, 0),
                kit.iso(job.getCreatedAt()),
                kit.iso(job.getCompletedAt()),
                readObject(job.getAssembledJson()),
                job.getProject() == null ? null : job.getProject().getId(),
                job.getProject() == null ? null : job.getProject().getName(),
                job.getCategory(),
                job.getSummary(),
                job.isPublished(),
                job.isPaused(),
                job.getWorkloadVersion(),
                readMap(job.getRequirementsJson()),
                job.getWorkMode(),
                job.getImportedCompletedUnits(),
                job.isRequireOwnerVerification(),
                official,
                awaiting,
                pending + assigned
        );
    }

    private Job mandelbrot(Session session, Wire.JobRequest request, Settings prefs, LocalDateTime now) {
        if (request.width() == null || request.height() == null || request.maxIter() == null || request.tiles() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "mandelbrot jobs need width, height, max_iter, and tiles");
        }
        int[] grid = TileMath.chooseGrid(request.width(), request.height(), request.tiles(), prefs.getMaxTasksPerJob());
        int count = grid[0] * grid[1];
        for (int index = 0; index < count; index++) {
            int[] rect = TileMath.tileRect(index, grid[0], grid[1], request.width(), request.height());
            if ((rect[2] - rect[0]) * (rect[3] - rect[1]) > TileMath.MAX_TILE_PIXELS) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "a tile would be too large to verify; increase the tile count or reduce the image"
                );
            }
        }
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("width", request.width());
        params.put("height", request.height());
        params.put("max_iter", request.maxIter());
        params.put("zoom", request.zoom() == null ? 1 : request.zoom());
        params.put("cols", grid[0]);
        params.put("rows", grid[1]);
        params.put("quality", request.quality() == null ? "standard" : request.quality());
        Job job = new Job();
        job.setId(kit.newId());
        job.setSession(session);
        job.setName(kit.cleanName(request.name(), "Mandelbrot", 60));
        job.setKind("mandelbrot");
        job.setStatus(Job.QUEUED);
        job.setTotalUnits(request.width() * request.height());
        job.setChunkSize(1);
        job.setSeed(request.maxIter());
        job.setParamsJson(write(params));
        job.setCreatedAt(now);
        describe(job, request);
        jobs.save(job);
        for (int index = 0; index < count; index++) {
            tasks.save(pending(job, index, index + 1, now));
        }
        kit.log(session, "job.created", "Job " + job.getName() + " created with " + count + " tiles");
        return job;
    }

    private Job sumSquares(Session session, Wire.JobRequest request, Settings prefs, LocalDateTime now) {
        if (request.totalUnits() == null || request.chunkSize() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "sum of squares jobs need total_units and chunk_size");
        }
        if (request.totalUnits() > 100_000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "sum of squares jobs are limited to 100000 steps so the total stays exact");
        }
        return ranged(session, request, prefs, now, "sum_squares", "Sum of squares");
    }

    private Job hashChain(Session session, Wire.JobRequest request, Settings prefs, LocalDateTime now) {
        if (request.totalUnits() == null || request.chunkSize() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "hash chain jobs need total_units and chunk_size");
        }
        return ranged(session, request, prefs, now, "hash_chain", "Hash chain");
    }

    private Job monteCarloPi(Session session, Wire.JobRequest request, Settings prefs, LocalDateTime now) {
        if (request.totalUnits() == null || request.chunkSize() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Monte Carlo Pi jobs need total_units and chunk_size");
        }
        if (request.totalUnits() > 5_000_000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Monte Carlo Pi jobs are limited to 5000000 samples");
        }
        return ranged(session, request, prefs, now, "monte_carlo_pi", "Monte Carlo Pi");
    }

    private Job render3d(Session session, Wire.JobRequest request, Settings prefs, LocalDateTime now) {
        if (request.width() == null || request.height() == null || request.tiles() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "3D rendering jobs need width, height, and tiles");
        }
        int samples = request.samples() == null ? 1 : request.samples();
        String scene = request.scene() == null || request.scene().isBlank() ? "default" : request.scene().trim().toLowerCase(Locale.ROOT);
        if (!Set.of("default", "twin").contains(scene)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "unsupported scene; use default or twin");
        }
        int[] grid = TileMath.chooseGrid(request.width(), request.height(), request.tiles(), prefs.getMaxTasksPerJob());
        int count = grid[0] * grid[1];
        for (int index = 0; index < count; index++) {
            int[] rect = TileMath.tileRect(index, grid[0], grid[1], request.width(), request.height());
            if ((rect[2] - rect[0]) * (rect[3] - rect[1]) > RenderMath.MAX_TILE_PIXELS) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "a tile would be too large to verify; increase the tile count or reduce the image"
                );
            }
        }
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("width", request.width());
        params.put("height", request.height());
        params.put("cols", grid[0]);
        params.put("rows", grid[1]);
        params.put("samples", samples);
        params.put("scene", scene);
        params.put("quality", request.quality() == null ? "standard" : request.quality());
        Job job = new Job();
        job.setId(kit.newId());
        job.setSession(session);
        job.setName(kit.cleanName(request.name(), "3D render", 60));
        job.setKind("render_3d");
        job.setStatus(Job.QUEUED);
        job.setTotalUnits(request.width() * request.height());
        job.setChunkSize(1);
        job.setSeed(samples);
        job.setParamsJson(write(params));
        job.setCreatedAt(now);
        describe(job, request);
        jobs.save(job);
        for (int index = 0; index < count; index++) {
            tasks.save(pending(job, index, index + 1, now));
        }
        kit.log(session, "job.created", "Job " + job.getName() + " created with " + count + " render tiles");
        return job;
    }

    private Job imageProcessing(Session session, Wire.JobRequest request, Settings prefs, LocalDateTime now) {
        if (request.assetId() == null || request.assetId().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "image processing jobs need an uploaded asset_id");
        }
        String operation;
        try {
            operation = ImageOps.normalizeOp(request.operation());
        } catch (IllegalArgumentException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, exception.getMessage());
        }
        JobAsset asset = assets.require(request.assetId());
        if (!asset.getSession().getId().equals(session.getId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "asset is in another session");
        }
        if (!JobAsset.INPUT_IMAGE.equals(asset.getKind())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "asset must be an input image");
        }
        BufferedImage image = assets.loadImage(asset);
        int width = image.getWidth();
        int height = image.getHeight();
        int tiles = request.tiles() == null ? 8 : request.tiles();
        int overlap = request.overlap() == null ? ("grayscale".equals(operation) || "brightness".equals(operation) || "contrast".equals(operation) ? 0 : 2) : request.overlap();
        if (overlap < 0 || overlap > 32) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "overlap must be between 0 and 32");
        }
        int[] grid = TileMath.chooseGrid(width, height, tiles, prefs.getMaxTasksPerJob());
        int count = grid[0] * grid[1];
        for (int index = 0; index < count; index++) {
            int[] rect = TileMath.tileRect(index, grid[0], grid[1], width, height);
            if ((rect[2] - rect[0]) * (rect[3] - rect[1]) > TileMath.MAX_TILE_PIXELS) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "a tile would be too large; increase the tile count"
                );
            }
        }
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("width", width);
        params.put("height", height);
        params.put("cols", grid[0]);
        params.put("rows", grid[1]);
        params.put("operation", operation);
        params.put("overlap", overlap);
        params.put("asset_id", asset.getId());
        Job job = new Job();
        job.setId(kit.newId());
        job.setSession(session);
        job.setName(kit.cleanName(request.name(), "Image filter", 60));
        job.setKind("image_processing");
        job.setStatus(Job.QUEUED);
        job.setTotalUnits(width * height);
        job.setChunkSize(1);
        job.setSeed(0);
        job.setParamsJson(write(params));
        job.setCreatedAt(now);
        describe(job, request);
        double approxGb = Math.max(0.25, (width * height * 4.0) / (1024 * 1024 * 1024));
        Map<String, Object> requirements = readMap(job.getRequirementsJson());
        if (requirements == null) {
            requirements = new LinkedHashMap<>();
        }
        requirements.put("min_memory_gb", request.minMemoryGb() == null ? Math.ceil(approxGb * 10) / 10.0 : request.minMemoryGb());
        requirements.put("image_pixels", width * height);
        job.setRequirementsJson(write(requirements));
        jobs.save(job);
        assets.attach(job, asset.getId());
        for (int index = 0; index < count; index++) {
            tasks.save(pending(job, index, index + 1, now));
        }
        kit.log(session, "job.created", "Job " + job.getName() + " created with " + count + " image tiles");
        return job;
    }

    private Job videoProcessing(Session session, Wire.JobRequest request, Settings prefs, LocalDateTime now) {
        if (request.assetId() == null || request.assetId().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "video processing jobs need an uploaded asset_id");
        }
        String operation = request.operation() == null || request.operation().isBlank()
                ? "grayscale"
                : request.operation().trim().toLowerCase(Locale.ROOT);
        if (!VIDEO_OPS.contains(operation)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "unsupported video operation; use grayscale, resize_half, or extract_frames");
        }
        JobAsset asset = assets.require(request.assetId());
        if (!asset.getSession().getId().equals(session.getId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "asset is in another session");
        }
        if (!JobAsset.INPUT_VIDEO.equals(asset.getKind())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "asset must be an input video");
        }
        int frameCount = request.frameCount() == null ? 24 : request.frameCount();
        if (frameCount < 1 || frameCount > 600) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "frame_count must be between 1 and 600");
        }
        double fps = request.fps() == null ? 2.0 : request.fps();
        int framesPerTask = request.framesPerTask() == null ? 4 : request.framesPerTask();
        if (framesPerTask < 1 || framesPerTask > 64) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "frames_per_task must be between 1 and 64");
        }
        List<int[]> ranges = new ArrayList<>();
        for (int cursor = 0; cursor < frameCount; cursor += framesPerTask) {
            ranges.add(new int[] {cursor, Math.min(frameCount, cursor + framesPerTask)});
        }
        if (ranges.size() > prefs.getMaxTasksPerJob()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "job would create " + ranges.size() + " tasks; limit is " + prefs.getMaxTasksPerJob()
            );
        }
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("operation", operation);
        params.put("asset_id", asset.getId());
        params.put("frame_count", frameCount);
        params.put("fps", fps);
        params.put("frames_per_task", framesPerTask);
        params.put("target_width", request.width() == null ? 320 : request.width());
        params.put("target_height", request.height() == null ? 180 : request.height());
        Job job = new Job();
        job.setId(kit.newId());
        job.setSession(session);
        job.setName(kit.cleanName(request.name(), "Video process", 60));
        job.setKind("video_processing");
        job.setStatus(Job.QUEUED);
        job.setTotalUnits(frameCount);
        job.setChunkSize(framesPerTask);
        job.setSeed(0);
        job.setParamsJson(write(params));
        job.setCreatedAt(now);
        describe(job, request);
        Map<String, Object> requirements = readMap(job.getRequirementsJson());
        if (requirements == null) {
            requirements = new LinkedHashMap<>();
        }
        requirements.put("min_memory_gb", request.minMemoryGb() == null ? 1.0 : request.minMemoryGb());
        requirements.put("needs_video_decode", true);
        job.setRequirementsJson(write(requirements));
        jobs.save(job);
        assets.attach(job, asset.getId());
        for (int[] range : ranges) {
            tasks.save(pending(job, range[0], range[1], now));
        }
        kit.log(session, "job.created", "Job " + job.getName() + " created with " + ranges.size() + " video segments");
        return job;
    }

    private Job ranged(Session session, Wire.JobRequest request, Settings prefs, LocalDateTime now, String kind, String fallbackName) {
        if (request.chunkSize() > prefs.getMaxChunk()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "chunk size exceeds the limit of " + prefs.getMaxChunk());
        }
        List<int[]> ranges = new ArrayList<>();
        for (int cursor = 0; cursor < request.totalUnits(); cursor += request.chunkSize()) {
            ranges.add(new int[] {cursor, Math.min(request.totalUnits(), cursor + request.chunkSize())});
        }
        if (ranges.size() > prefs.getMaxTasksPerJob()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "job would create " + ranges.size() + " tasks; limit is " + prefs.getMaxTasksPerJob()
            );
        }
        Job job = new Job();
        job.setId(kit.newId());
        job.setSession(session);
        job.setName(kit.cleanName(request.name(), fallbackName, 60));
        job.setKind(kind);
        job.setStatus(Job.QUEUED);
        job.setTotalUnits(request.totalUnits());
        job.setChunkSize(request.chunkSize());
        job.setSeed("hash_chain".equals(kind) || "monte_carlo_pi".equals(kind) ? kit.randomSeed() : 0);
        job.setCreatedAt(now);
        describe(job, request);
        jobs.save(job);
        for (int[] range : ranges) {
            tasks.save(pending(job, range[0], range[1], now));
        }
        kit.log(session, "job.created", "Job " + job.getName() + " created with " + ranges.size() + " tasks");
        return job;
    }

    private Task pending(Job job, int start, int end, LocalDateTime now) {
        Task task = new Task();
        task.setId(kit.newId());
        task.setJob(job);
        task.setStatus(Task.PENDING);
        task.setAttemptNumber(0);
        task.setStartUnit(start);
        task.setEndUnit(end);
        task.setCreatedAt(now);
        return task;
    }

    @Transactional
    public List<Wire.ProjectView> projects(String sessionId, String masterToken) {
        kit.requireMaster(sessionId, masterToken);
        return projects.findBySession_IdOrderByCreatedAtAsc(sessionId).stream()
                .map(project -> new Wire.ProjectView(
                        project.getId(),
                        sessionId,
                        project.getName(),
                        project.getDescription(),
                        kit.iso(project.getCreatedAt())
                ))
                .toList();
    }

    @Transactional
    public Wire.ProjectView createProject(String sessionId, String masterToken, String name, String description) {
        Session session = kit.requireMaster(sessionId, masterToken);
        if (projects.countBySession_Id(session.getId()) >= 40) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "session project limit reached");
        }
        Project project = new Project();
        project.setId(kit.newId());
        project.setSession(session);
        project.setName(kit.cleanName(name, "Project", 80));
        project.setDescription(description == null ? "" : description.trim().substring(0, Math.min(500, description.trim().length())));
        project.setCreatedAt(kit.now());
        projects.save(project);
        kit.log(session, "project.created", "Project " + project.getName() + " created");
        return new Wire.ProjectView(project.getId(), sessionId, project.getName(), project.getDescription(), kit.iso(project.getCreatedAt()));
    }

    @Transactional
    public Wire.JobView publish(String jobId, String masterToken) {
        Job job = requireJob(jobId);
        kit.requireMaster(job.getSession().getId(), masterToken);
        if (Job.CANCELLED.equals(job.getStatus()) || Job.COMPLETED.equals(job.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "this job cannot be started");
        }
        if (Workloads.requireExecutable(job.getKind()) == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, Workloads.ADAPTER_MISSING);
        }
        job.setPublished(true);
        job.setPaused(false);
        if (Job.DRAFT.equals(job.getStatus())) {
            job.setStatus(Job.QUEUED);
        }
        kit.log(job.getSession(), "job.published", "Job " + job.getName() + " is available to contributors");
        kit.publish(job.getSession().getId(), "jobs");
        return view(job);
    }

    @Transactional
    public Wire.JobView pause(String jobId, String masterToken) {
        Job job = requireJob(jobId);
        kit.requireMaster(job.getSession().getId(), masterToken);
        job.setPaused(true);
        kit.log(job.getSession(), "job.paused", "Job " + job.getName() + " paused");
        kit.publish(job.getSession().getId(), "jobs");
        return view(job);
    }

    @Transactional
    public Wire.JobView resumeJob(String jobId, String masterToken) {
        Job job = requireJob(jobId);
        kit.requireMaster(job.getSession().getId(), masterToken);
        if (Job.CANCELLED.equals(job.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "this job is cancelled");
        }
        job.setPaused(false);
        kit.log(job.getSession(), "job.resumed", "Job " + job.getName() + " resumed");
        kit.publish(job.getSession().getId(), "jobs");
        return view(job);
    }

    @Transactional
    public Wire.JobView cancel(String jobId, String masterToken) {
        Job job = requireJob(jobId);
        kit.requireMaster(job.getSession().getId(), masterToken);
        job.setStatus(Job.CANCELLED);
        job.setPublished(false);
        job.setPaused(true);
        kit.log(job.getSession(), "job.cancelled", "Job " + job.getName() + " cancelled");
        kit.publish(job.getSession().getId(), "jobs");
        return view(job);
    }

    private Job recordReview(Session session, Wire.JobRequest request, Settings prefs, LocalDateTime now) {
        List<String> records = request.records() == null ? List.of() : request.records().stream()
                .filter(item -> item != null && !item.isBlank())
                .map(String::trim)
                .toList();
        if (records.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "record review jobs need at least one text record");
        }
        if (records.size() > prefs.getMaxTasksPerJob()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "too many records for one job");
        }
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("records", records);
        params.put("instructions", request.summary() == null || request.summary().isBlank()
                ? "Read the assigned record. Correct typos or unclear wording, then submit."
                : request.summary().trim());
        Job job = new Job();
        job.setId(kit.newId());
        job.setSession(session);
        job.setName(kit.cleanName(request.name(), "Record review", 60));
        job.setKind("record_review");
        job.setStatus(Job.QUEUED);
        job.setTotalUnits(records.size());
        job.setChunkSize(1);
        job.setSeed(0);
        job.setParamsJson(write(params));
        job.setCreatedAt(now);
        describe(job, request);
        jobs.save(job);
        for (int index = 0; index < records.size(); index++) {
            tasks.save(pending(job, index, index + 1, now));
        }
        kit.log(session, "job.created", "Job " + job.getName() + " created with " + records.size() + " review tasks");
        return job;
    }

    private void describe(Job job, Wire.JobRequest request) {
        Workloads.Spec spec = Workloads.requireExecutable(job.getKind());
        boolean publish = request.publish() == null || request.publish();
        job.setCategory(spec.category());
        job.setWorkMode(spec.workMode());
        if (request.workMode() != null && !request.workMode().isBlank() && !request.workMode().equals(spec.workMode())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "This workload only supports the " + spec.workMode() + " work mode.");
        }
        job.setSummary(request.summary() == null ? "" : request.summary().trim());
        job.setPublished(publish);
        job.setPaused(false);
        job.setWorkloadVersion(spec.version());
        if (!publish) {
            job.setStatus(Job.DRAFT);
        }
        Map<String, Object> requirements = new LinkedHashMap<>();
        requirements.put("min_cores", request.minCores() == null ? spec.minCores() : request.minCores());
        if (request.minMemoryGb() != null) {
            requirements.put("min_memory_gb", request.minMemoryGb());
        }
        requirements.put("gpu", Boolean.TRUE.equals(request.requiresGpu()) || spec.gpu());
        requirements.put("estimate", "Logical processors and device memory are browser reports. They are not CPU utilisation or installed RAM.");
        job.setRequirementsJson(write(requirements));
        if (request.projectId() != null && !request.projectId().isBlank()) {
            Project project = projects.findById(request.projectId())
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "project not found"));
            if (!project.getSession().getId().equals(job.getSession().getId())) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "project is in another session");
            }
            job.setProject(project);
        }
    }

    private Job requireJob(String jobId) {
        return jobs.findById(jobId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "job not found"));
    }

    private String write(Map<String, Object> value) {
        try {
            return json.writeValueAsString(value);
        } catch (Exception exception) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Unexpected error");
        }
    }

    private Map<String, Object> readMap(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return json.readValue(value, MAP);
        } catch (Exception exception) {
            return null;
        }
    }

    private Object readObject(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return json.readValue(value, Object.class);
        } catch (Exception exception) {
            return null;
        }
    }

    private static int number(Map<String, Object> params, String key) {
        Object value = params.get(key);
        if (value instanceof Number number) {
            return number.intValue();
        }
        throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Unexpected error");
    }
}
