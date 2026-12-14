import { describe, expect, it } from "vitest";
import {
  canClaimWork,
  connectionState,
  headline,
  restoreAction,
  resumeFrom,
  workState,
} from "./contributor";
import type { ClaimedTask } from "./types";

const task = (kind: string, step: number | undefined): ClaimedTask => ({
  task_id: "task",
  job_id: "job",
  attempt_id: "attempt",
  attempt_number: 1,
  lease_token: "lease",
  lease_expires_at: "2099-01-01T00:00:00Z",
  kind,
  start: 0,
  end: 10,
  seed: 1,
  checkpoint_step: step,
  checkpoint_sum: step == null ? undefined : 9,
});

describe("contributor restoration", () => {
  it("sends an active member with a stored worker straight to the dashboard", () => {
    expect(restoreAction({ membership: "active", workerId: "w1", storedWorkerId: "w1" })).toBe("dashboard");
  });

  it("reconnects the same worker when the secret is missing", () => {
    expect(restoreAction({ membership: "active", workerId: "w1", storedWorkerId: null })).toBe("reconnect");
    expect(restoreAction({ membership: "active", workerId: "w1", storedWorkerId: "other" })).toBe("reconnect");
  });

  it("does not silently restore a contributor who left", () => {
    expect(restoreAction({ membership: "left", workerId: "w1", storedWorkerId: "w1" })).toBe("join");
    expect(restoreAction({ membership: "none", workerId: null, storedWorkerId: "w1" })).toBe("join");
    expect(restoreAction({ membership: "removed", workerId: "w1", storedWorkerId: "w1" })).toBe("removed");
  });

  it("does not claim work while offline, paused, or outside an active session", () => {
    const ready = {
      online: true,
      paused: false,
      hidden: false,
      allowBackground: false,
      sessionActive: true,
      benchmarking: false,
      atCapacity: false,
      authorized: true,
    };
    expect(canClaimWork(ready)).toBe(true);
    expect(canClaimWork({ ...ready, authorized: false })).toBe(false);
    expect(canClaimWork({ ...ready, authorized: false, hidden: true, allowBackground: true })).toBe(false);
    expect(canClaimWork({ ...ready, online: false })).toBe(false);
    expect(canClaimWork({ ...ready, paused: true })).toBe(false);
    expect(canClaimWork({ ...ready, sessionActive: false })).toBe(false);
    expect(canClaimWork({ ...ready, hidden: true })).toBe(false);
    expect(canClaimWork({ ...ready, hidden: true, allowBackground: true })).toBe(true);
  });

  it("distinguishes connection and work", () => {
    expect(headline(workState("online", false), connectionState({
      online: true,
      syncing: false,
      workerStatus: "online",
      socket: "open",
      heartbeatReady: true,
      heartbeatFailed: false,
    }))).toBe("waiting");
    expect(headline(workState("online", true), connectionState({
      online: true,
      syncing: false,
      workerStatus: "online",
      socket: "open",
      heartbeatReady: true,
      heartbeatFailed: false,
    }))).toBe("executing");
    expect(connectionState({
      online: false,
      syncing: false,
      workerStatus: "online",
      socket: "open",
      heartbeatReady: true,
      heartbeatFailed: false,
    })).toBe("offline");
    expect(connectionState({
      online: false,
      syncing: false,
      hasTask: true,
      workerStatus: "online",
      socket: "open",
      heartbeatReady: true,
      heartbeatFailed: false,
    })).toBe("offline_work");
    expect(connectionState({
      online: true,
      syncing: false,
      workerStatus: "online",
      socket: "unauthorized",
      heartbeatReady: false,
      heartbeatFailed: false,
    })).toBe("session_expired");
    expect(connectionState({
      online: true,
      syncing: true,
      workerStatus: "online",
      socket: "open",
      heartbeatReady: true,
      heartbeatFailed: false,
    })).toBe("syncing");
    expect(headline("paused", "online")).toBe("paused");
    expect(headline("left", "disconnected")).toBe("left");
  });

  it("resumes hash and sum checkpoints and restarts Mandelbrot tiles", () => {
    expect(resumeFrom(task("hash_chain", 4))).toEqual({ step: 4, sum: 9 });
    expect(resumeFrom(task("sum_squares", 4))).toEqual({ step: 4, sum: 9 });
    expect(resumeFrom(task("monte_carlo_pi", 4))).toEqual({ step: 4, sum: 9 });
    expect(resumeFrom(task("mandelbrot", 4))).toBeNull();
    expect(resumeFrom(task("hash_chain", undefined))).toBeNull();
  });
});
