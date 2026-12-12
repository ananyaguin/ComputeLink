package com.computelink.service;

import com.computelink.compute.TileMath;
import com.computelink.domain.Job;
import com.computelink.domain.Session;
import com.computelink.domain.Settings;
import com.computelink.domain.Task;
import com.computelink.dto.Wire;
import com.computelink.repository.JobRepository;
import com.computelink.repository.TaskRepository;
import com.computelink.repository.TaskResultRepository;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class JobService {

    private static final Set<String> KINDS = Set.of("hash_chain", "mandelbrot", "sum_squares");
    private static final Set<String> QUALITIES = Set.of("draft", "standard", "fine");
    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {
    };

    private final CoordinatorKit kit;
    private final JobRepository jobs;
    private final TaskRepository tasks;
    private final TaskResultRepository results;
    private final ObjectMapper json;

    public JobService(
            CoordinatorKit kit,
            JobRepository jobs,
            TaskRepository tasks,
            TaskResultRepository results,
            ObjectMapper json
    ) {
        this.kit = kit;
        this.jobs = jobs;
        this.tasks = tasks;
        this.results = results;
        this.json = json;
    }

    @Transactional
    public Wire.JobView create(String sessionId, String masterToken, Wire.JobRequest request) {
        Session session = kit.requireMaster(sessionId, masterToken);
        if (Session.STOPPED.equals(session.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "session is stopped");
        }
        String kind = request.kind() == null || request.kind().isBlank() ? "hash_chain" : request.kind();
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
        if (!"mandelbrot".equals(job.getKind()) || params == null) {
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
                readObject(job.getAssembledJson())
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
        job.setSeed("hash_chain".equals(kind) ? kit.randomSeed() : 0);
        job.setCreatedAt(now);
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
