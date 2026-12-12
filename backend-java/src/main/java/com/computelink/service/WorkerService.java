package com.computelink.service;

import com.computelink.domain.Session;
import com.computelink.domain.Settings;
import com.computelink.domain.Worker;
import com.computelink.domain.WorkerTelemetry;
import com.computelink.dto.Wire;
import com.computelink.repository.WorkerRepository;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class WorkerService {

    static final String WORK_DESCRIPTION =
            "Each task is either a fixed 32-bit hash chain or one tile of a Mandelbrot image. "
                    + "The steps run in a Web Worker on this device. The coordinator checks a hash chain in full, "
                    + "and checks a Mandelbrot tile by its checksum plus a sample of pixels. It stores the pixels this browser computed. "
                    + "Workers never download or run arbitrary code.";

    static final String CONSENT_TEXT =
            "Joining lets this browser spend CPU time on those tasks while this page stays open. "
                    + "You can pause or leave at any time. The page reports logical processors, a device-memory hint "
                    + "when the browser provides one, a short benchmark, and real task times. "
                    + "It cannot read exact CPU utilization or free RAM.";

    private static final Set<String> DEVICE_TYPES = Set.of("desktop", "mobile", "tablet", "unknown");

    private final CoordinatorKit kit;
    private final WorkerRepository workers;
    private final TaskService tasks;

    public WorkerService(CoordinatorKit kit, WorkerRepository workers, TaskService tasks) {
        this.kit = kit;
        this.workers = workers;
        this.tasks = tasks;
    }

    @Transactional
    public Wire.JoinInfo joinInfo(String sessionId, String joinToken) {
        Session session = kit.requireSession(sessionId);
        rejectJoin(session, joinToken);
        int connected = 0;
        for (Worker worker : workers.findBySession_IdOrderByJoinedAtAsc(session.getId())) {
            String status = statusOf(worker);
            if ("online".equals(status) || "paused".equals(status)) {
                connected++;
            }
        }
        return new Wire.JoinInfo(
                session.getId(),
                session.getName(),
                session.getDescription(),
                session.getStatus(),
                WORK_DESCRIPTION,
                CONSENT_TEXT,
                connected,
                kit.iso(session.getJoinTokenExpiresAt())
        );
    }

    @Transactional(readOnly = true)
    public Wire.JoinInfo invitation(String token) {
        Session session = kit.findInvitation(token).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.NOT_FOUND, "This invitation does not exist or has been revoked."));
        if (session.getJoinTokenExpiresAt().isBefore(kit.now())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "This invitation has expired.");
        }
        if (Session.STOPPED.equals(session.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This session has stopped and is not accepting contributors.");
        }
        return joinInfo(session.getId(), token);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.JoinResult join(String sessionId, Wire.JoinRequest request) {
        Session session = kit.requireSession(sessionId);
        rejectJoin(session, request.token());
        if (workers.countBySession_Id(session.getId()) >= CoordinatorKit.MAX_WORKERS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "session worker limit reached");
        }
        checkDevice(request.deviceType());
        LocalDateTime now = kit.now();
        Settings prefs = kit.settings();
        String workerId = kit.newId();
        String workerToken = kit.newToken();
        Worker worker = new Worker();
        worker.setId(workerId);
        worker.setSession(session);
        worker.setDisplayName(kit.cleanName(request.displayName(), "Worker " + workerId.substring(0, 4), 40));
        worker.setPaused(false);
        worker.setConnected(true);
        worker.setWorkerTokenHash(kit.sha256(workerToken));
        worker.setLastSeenAt(now);
        worker.setMissedHeartbeats(0);
        worker.setJoinedAt(now);
        worker.setUserAgent(clip(request.userAgent(), 300));
        worker.setBrowser(clip(request.browser(), 40));
        worker.setDeviceType(request.deviceType() == null || request.deviceType().isBlank() ? "unknown" : request.deviceType());
        worker.setHardwareConcurrency(request.hardwareConcurrency());
        worker.setDeviceMemoryGb(request.deviceMemoryGb());
        workers.save(worker);
        telemetry(worker, "join", now);
        kit.log(session, "worker.joined", worker.getDisplayName() + " joined" + capabilityPhrase(worker));
        kit.publish(session.getId(), "workers");
        return new Wire.JoinResult(
                worker.getId(),
                workerToken,
                worker.getDisplayName(),
                session.getStatus(),
                prefs.getHeartbeatIntervalS(),
                prefs.getBenchmarkIters()
        );
    }

    @Transactional(readOnly = true)
    public List<Wire.WorkerView> list(String sessionId, String masterToken) {
        kit.requireMaster(sessionId, masterToken);
        return workers.findBySession_IdOrderByJoinedAtAsc(sessionId).stream().map(this::view).toList();
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.HeartbeatView heartbeat(String workerId, String token) {
        Worker worker = workers.lockById(workerId).orElse(null);
        if (worker == null || !kit.tokenOk(worker.getWorkerTokenHash(), token)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid worker token");
        }
        if (worker.getLeftAt() != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "worker has left the session");
        }
        Settings prefs = kit.settings();
        LocalDateTime now = kit.now();
        boolean reconnected = touch(worker, now);
        if (reconnected) {
            kit.log(worker.getSession(), "worker.online", worker.getDisplayName() + " heartbeat resumed");
            kit.publish(worker.getSession().getId(), "workers");
        }
        return new Wire.HeartbeatView(
                true,
                statusOf(worker),
                worker.getMissedHeartbeats(),
                prefs.getHeartbeatIntervalS(),
                worker.getSession().getStatus(),
                kit.iso(now),
                prefs.getMaxInflight(),
                (int) tasks.completedAttempts(worker.getId())
        );
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.WorkerView capabilities(String workerId, String token, Wire.CapabilityRequest request) {
        Worker worker = lockedWorker(workerId, token);
        checkDevice(request.deviceType());
        apply(worker, request);
        LocalDateTime now = kit.now();
        touch(worker, now);
        String note = request.benchmarkMs() != null ? "benchmark" : "capabilities";
        telemetry(worker, note, now);
        if (request.benchmarkMs() != null) {
            kit.log(
                    worker.getSession(),
                    "worker.benchmark",
                    worker.getDisplayName() + " benchmark finished in " + Math.round(request.benchmarkMs()) + " ms"
            );
        }
        kit.publish(worker.getSession().getId(), "workers");
        return view(worker);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.WorkerView pause(String workerId, String token) {
        Worker worker = lockedWorker(workerId, token);
        LocalDateTime now = kit.now();
        touch(worker, now);
        if (!worker.isPaused()) {
            worker.setPaused(true);
            kit.log(worker.getSession(), "worker.paused", worker.getDisplayName() + " paused computing");
        }
        tasks.releaseWorker(worker, now, "worker paused");
        kit.publish(worker.getSession().getId(), "all");
        return view(worker);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.WorkerView resume(String workerId, String token) {
        Worker worker = lockedWorker(workerId, token);
        touch(worker, kit.now());
        if (worker.isPaused()) {
            worker.setPaused(false);
            kit.log(worker.getSession(), "worker.resumed", worker.getDisplayName() + " resumed computing");
        }
        kit.publish(worker.getSession().getId(), "workers");
        return view(worker);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Wire.WorkerView leave(String workerId, String token) {
        Worker worker = workers.lockById(workerId).orElse(null);
        if (worker == null || !kit.tokenOk(worker.getWorkerTokenHash(), token)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid worker token");
        }
        if (worker.getLeftAt() == null) {
            LocalDateTime now = kit.now();
            worker.setLeftAt(now);
            worker.setPaused(true);
            worker.setConnected(false);
            tasks.releaseWorker(worker, now, "worker left");
            kit.log(worker.getSession(), "worker.left", worker.getDisplayName() + " left the session");
            kit.publish(worker.getSession().getId(), "all");
        }
        return view(worker);
    }

    public Wire.WorkerView view(Worker worker) {
        return new Wire.WorkerView(
                worker.getId(),
                worker.getSession().getId(),
                worker.getDisplayName(),
                statusOf(worker),
                kit.socketConnected(worker.getId()) && worker.getLeftAt() == null,
                worker.isPaused(),
                worker.getMissedHeartbeats(),
                kit.iso(worker.getLastSeenAt()),
                kit.iso(worker.getJoinedAt()),
                kit.iso(worker.getLeftAt()),
                worker.getBrowser(),
                worker.getDeviceType(),
                worker.getUserAgent(),
                worker.getHardwareConcurrency(),
                worker.getDeviceMemoryGb(),
                worker.getBenchmarkMs(),
                worker.getLastTaskMs()
        );
    }

    public static String statusOf(Worker worker) {
        if (worker.getLeftAt() != null) {
            return "left";
        }
        if (!worker.isConnected()) {
            return "offline";
        }
        if (worker.isPaused()) {
            return "paused";
        }
        return "online";
    }

    boolean touch(Worker worker, LocalDateTime now) {
        boolean reconnected = !worker.isConnected();
        worker.setLastSeenAt(now);
        worker.setMissedHeartbeats(0);
        worker.setConnected(true);
        return reconnected;
    }

    private Worker lockedWorker(String workerId, String token) {
        Worker worker = workers.lockById(workerId).orElse(null);
        if (worker == null || !kit.tokenOk(worker.getWorkerTokenHash(), token)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid worker token");
        }
        if (worker.getLeftAt() != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "worker has left the session");
        }
        return worker;
    }

    private void rejectJoin(Session session, String token) {
        boolean badToken = !kit.tokenOk(session.getJoinTokenHash(), token);
        boolean expired = session.getJoinTokenExpiresAt().isBefore(kit.now());
        if (badToken || expired) {
            if (!Session.STOPPED.equals(session.getStatus())) {
                kit.log(session, "session.join_rejected", "Rejected a join attempt", "warn");
            }
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid or expired join link");
        }
        if (Session.STOPPED.equals(session.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This session has stopped and is not accepting contributors.");
        }
    }

    private void apply(Worker worker, Wire.CapabilityRequest request) {
        if (request.hardwareConcurrency() != null) {
            worker.setHardwareConcurrency(request.hardwareConcurrency());
        }
        if (request.deviceMemoryGb() != null) {
            worker.setDeviceMemoryGb(request.deviceMemoryGb());
        }
        if (request.benchmarkMs() != null) {
            worker.setBenchmarkMs(request.benchmarkMs());
        }
        if (request.lastTaskMs() != null) {
            worker.setLastTaskMs(request.lastTaskMs());
        }
        if (request.userAgent() != null) {
            worker.setUserAgent(clip(request.userAgent(), 300));
        }
        if (request.browser() != null) {
            worker.setBrowser(clip(request.browser(), 40));
        }
        if (request.deviceType() != null) {
            worker.setDeviceType(request.deviceType());
        }
    }

    private void telemetry(Worker worker, String note, LocalDateTime now) {
        WorkerTelemetry row = new WorkerTelemetry();
        row.setWorker(worker);
        row.setHardwareConcurrency(worker.getHardwareConcurrency());
        row.setDeviceMemoryGb(worker.getDeviceMemoryGb());
        row.setBenchmarkMs(worker.getBenchmarkMs());
        row.setLastTaskMs(worker.getLastTaskMs());
        row.setUserAgent(worker.getUserAgent());
        row.setBrowser(worker.getBrowser());
        row.setDeviceType(worker.getDeviceType());
        row.setNote(note);
        row.setRecordedAt(now);
        tasks.saveTelemetry(row);
    }

    private static void checkDevice(String deviceType) {
        if (deviceType != null && !deviceType.isBlank() && !DEVICE_TYPES.contains(deviceType)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "unsupported device type");
        }
    }

    private static String clip(String value, int limit) {
        if (value == null) {
            return "";
        }
        return value.length() <= limit ? value : value.substring(0, limit);
    }

    private static String capabilityPhrase(Worker worker) {
        StringBuilder phrase = new StringBuilder();
        if (worker.getHardwareConcurrency() != null) {
            phrase.append(worker.getHardwareConcurrency()).append(" logical processors reported");
        }
        if (worker.getDeviceMemoryGb() != null) {
            if (!phrase.isEmpty()) {
                phrase.append(", ");
            }
            phrase.append("device memory hint ").append(trimNumber(worker.getDeviceMemoryGb())).append(" GB");
        }
        if (worker.getBrowser() != null && !worker.getBrowser().isBlank()) {
            if (!phrase.isEmpty()) {
                phrase.append(", ");
            }
            phrase.append(worker.getBrowser());
        }
        return phrase.isEmpty() ? "" : " (" + phrase + ")";
    }

    private static String trimNumber(double value) {
        if (value == Math.rint(value)) {
            return Long.toString((long) value);
        }
        return Double.toString(value);
    }
}
