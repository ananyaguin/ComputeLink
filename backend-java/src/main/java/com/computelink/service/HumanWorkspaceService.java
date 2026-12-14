package com.computelink.service;

import com.computelink.domain.HumanDraft;
import com.computelink.domain.Task;
import com.computelink.domain.Worker;
import com.computelink.dto.Wire;
import com.computelink.repository.HumanDraftRepository;
import com.computelink.repository.TaskRepository;
import com.computelink.repository.WorkerRepository;
import java.time.LocalDateTime;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class HumanWorkspaceService {

    private final CoordinatorKit kit;
    private final HumanDraftRepository drafts;
    private final TaskRepository tasks;
    private final WorkerRepository workers;

    public HumanWorkspaceService(
            CoordinatorKit kit,
            HumanDraftRepository drafts,
            TaskRepository tasks,
            WorkerRepository workers
    ) {
        this.kit = kit;
        this.drafts = drafts;
        this.tasks = tasks;
        this.workers = workers;
    }

    @Transactional
    public Wire.DraftView saveDraft(String taskId, String workerId, String token, String text) {
        Worker worker = lockWorker(workerId, token);
        Task task = tasks.findById(taskId).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "task not found"));
        if (task.getAssignedWorker() == null || !task.getAssignedWorker().getId().equals(worker.getId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "This task is not assigned to this worker.");
        }
        LocalDateTime now = kit.now();
        HumanDraft draft = drafts.findByTaskIdAndWorkerId(taskId, worker.getId()).orElseGet(HumanDraft::new);
        if (draft.getId() == null) {
            draft.setId(kit.newId());
            draft.setTaskId(taskId);
            draft.setWorkerId(worker.getId());
        }
        draft.setDraftText(text == null ? "" : text);
        draft.setUpdatedAt(now);
        drafts.save(draft);
        return new Wire.DraftView(taskId, draft.getDraftText(), kit.iso(draft.getUpdatedAt()));
    }

    @Transactional(readOnly = true)
    public Wire.DraftView loadDraft(String taskId, String workerId, String token) {
        Worker worker = lockWorker(workerId, token);
        HumanDraft draft = drafts.findByTaskIdAndWorkerId(taskId, worker.getId()).orElse(null);
        if (draft == null) {
            return new Wire.DraftView(taskId, "", null);
        }
        return new Wire.DraftView(taskId, draft.getDraftText(), kit.iso(draft.getUpdatedAt()));
    }

    private Worker lockWorker(String workerId, String token) {
        Worker worker = workers.lockById(workerId == null ? "" : workerId).orElse(null);
        if (worker == null || !kit.tokenOk(worker.getWorkerTokenHash(), token)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "invalid worker token");
        }
        if (worker.getLeftAt() != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "worker has left the session");
        }
        return worker;
    }
}
