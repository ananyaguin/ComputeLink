import type { JobStatus, SessionStatus, TaskStatus, WorkerStatus } from "./types";

const taskLabels: Record<TaskStatus, string> = {
  PENDING: "Pending",
  ASSIGNED: "Assigned",
  RUNNING: "Running",
  COMPLETED: "Completed",
  FAILED: "Failed",
  REQUEUED: "Requeued",
};

const sessionLabels: Record<SessionStatus, string> = {
  created: "Created",
  active: "Active",
  paused: "Paused",
  completed: "Completed",
  stopped: "Stopped",
};

const workerLabels: Record<WorkerStatus, string> = {
  online: "Online",
  paused: "Paused",
  offline: "Offline",
  left: "Left",
};

const jobLabels: Record<JobStatus, string> = {
  draft: "Draft",
  queued: "Queued",
  running: "Running",
  completed: "Completed",
  needs_attention: "Needs attention",
  cancelled: "Cancelled",
};

export function taskLabel(status: TaskStatus): string {
  switch (status) {
    case "PENDING":
    case "ASSIGNED":
    case "RUNNING":
    case "COMPLETED":
    case "FAILED":
    case "REQUEUED":
      return taskLabels[status];
    default: {
      const unexpected: never = status;
      return unexpected;
    }
  }
}

export function sessionLabel(status: SessionStatus): string {
  switch (status) {
    case "created":
    case "active":
    case "paused":
    case "completed":
    case "stopped":
      return sessionLabels[status];
    default: {
      const unexpected: never = status;
      return unexpected;
    }
  }
}

export function workerLabel(status: WorkerStatus): string {
  switch (status) {
    case "online":
    case "paused":
    case "offline":
    case "left":
      return workerLabels[status];
    default: {
      const unexpected: never = status;
      return unexpected;
    }
  }
}

export function jobLabel(status: JobStatus): string {
  switch (status) {
    case "draft":
    case "queued":
    case "running":
    case "completed":
    case "needs_attention":
    case "cancelled":
      return jobLabels[status];
    default: {
      const unexpected: never = status;
      return unexpected;
    }
  }
}

export function statusLabel(value: string): string {
  if (value in taskLabels) return taskLabels[value as TaskStatus];
  if (value in sessionLabels) return sessionLabels[value as SessionStatus];
  if (value in workerLabels) return workerLabels[value as WorkerStatus];
  if (value in jobLabels) return jobLabels[value as JobStatus];
  return value;
}
