import type { ClaimedTask, WorkerStatus } from "./types";
import type { SocketState } from "./socket";

export type MembershipState = "none" | "active" | "left" | "removed";
export type RestoreAction = "dashboard" | "reconnect" | "join" | "removed";
export type ConnectionState = "online" | "connecting" | "disconnected" | "syncing" | "offline_work" | "sync_failed";
export type WorkState = "waiting" | "executing" | "paused" | "left";
export type Headline =
  | "connecting"
  | "online"
  | "waiting"
  | "executing"
  | "disconnected"
  | "syncing"
  | "offline_work"
  | "sync_failed"
  | "paused"
  | "left";

export const CLOSED_PAGE =
  "Closing this page stops computing. Saved checkpoints and queued results stay on this device.";

export function restoreAction(input: {
  membership: MembershipState;
  workerId: string | null;
  storedWorkerId: string | null;
}): RestoreAction {
  switch (input.membership) {
    case "removed":
      return "removed";
    case "none":
    case "left":
      return "join";
    case "active":
      if (input.workerId && input.storedWorkerId === input.workerId) return "dashboard";
      return "reconnect";
    default: {
      const unexpected: never = input.membership;
      return unexpected;
    }
  }
}

export function connectionState(input: {
  online: boolean;
  syncing: boolean;
  syncFailed?: boolean;
  hasTask?: boolean;
  workerStatus: WorkerStatus;
  socket: SocketState;
  heartbeatReady: boolean;
  heartbeatFailed: boolean;
}): ConnectionState {
  const down = !input.online || input.heartbeatFailed || input.workerStatus === "offline";
  if (input.syncFailed && !input.syncing && !down) return "sync_failed";
  switch (input.socket) {
    case "unauthorized":
      return "disconnected";
    case "connecting":
    case "closed":
      if (down && input.hasTask) return "offline_work";
      if (down) return "disconnected";
      if (input.syncing) return "syncing";
      return "connecting";
    case "open":
      if (down && input.hasTask) return "offline_work";
      if (down) return "disconnected";
      if (input.syncing) return "syncing";
      if (!input.heartbeatReady) return "connecting";
      return "online";
    default: {
      const unexpected: never = input.socket;
      return unexpected;
    }
  }
}

export function workState(workerStatus: WorkerStatus, hasTask: boolean): WorkState {
  switch (workerStatus) {
    case "left":
      return "left";
    case "paused":
      return "paused";
    case "online":
    case "offline":
      return hasTask ? "executing" : "waiting";
    default: {
      const unexpected: never = workerStatus;
      return unexpected;
    }
  }
}

export function headline(work: WorkState, connection: ConnectionState): Headline {
  switch (work) {
    case "left":
      return "left";
    case "paused":
      return "paused";
    case "executing":
      if (connection === "offline_work") return "offline_work";
      if (connection === "disconnected") return "disconnected";
      if (connection === "syncing") return "syncing";
      if (connection === "sync_failed") return "sync_failed";
      return "executing";
    case "waiting":
      if (connection === "offline_work") return "offline_work";
      if (connection === "disconnected") return "disconnected";
      if (connection === "syncing") return "syncing";
      if (connection === "sync_failed") return "sync_failed";
      if (connection === "connecting") return "connecting";
      return "waiting";
    default: {
      const unexpected: never = work;
      return unexpected;
    }
  }
}

export function headlineLabel(value: Headline): string {
  switch (value) {
    case "connecting":
      return "Connecting";
    case "online":
      return "Connected";
    case "waiting":
      return "Waiting for work";
    case "executing":
      return "Executing task";
    case "disconnected":
      return "Temporarily disconnected";
    case "offline_work":
      return "Working offline";
    case "syncing":
      return "Synchronizing";
    case "sync_failed":
      return "Failed synchronization";
    case "paused":
      return "Paused";
    case "left":
      return "Intentionally left";
    default: {
      const unexpected: never = value;
      return unexpected;
    }
  }
}

export function connectionLabel(value: ConnectionState): string {
  switch (value) {
    case "online":
      return "Connected";
    case "connecting":
      return "Connecting";
    case "disconnected":
      return "Temporarily disconnected";
    case "offline_work":
      return "Working offline";
    case "syncing":
      return "Synchronizing";
    case "sync_failed":
      return "Failed synchronization";
    default: {
      const unexpected: never = value;
      return unexpected;
    }
  }
}

export function canClaimWork(input: {
  online: boolean;
  paused: boolean;
  hidden: boolean;
  allowBackground: boolean;
  sessionActive: boolean;
  benchmarking: boolean;
  atCapacity: boolean;
  authorized: boolean;
}): boolean {
  return (
    input.online &&
    !input.paused &&
    input.sessionActive &&
    !input.benchmarking &&
    !input.atCapacity &&
    input.authorized &&
    (!input.hidden || input.allowBackground)
  );
}

export function resumeFrom(task: ClaimedTask): { step: number; sum: number } | null {
  if (task.kind !== "hash_chain" && task.kind !== "sum_squares" && task.kind !== "monte_carlo_pi") return null;
  if (task.checkpoint_step == null || task.checkpoint_sum == null) return null;
  return { step: task.checkpoint_step, sum: task.checkpoint_sum };
}
