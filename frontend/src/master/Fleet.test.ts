import { describe, expect, it } from "vitest";
import { ownerContributorState } from "./Fleet";
import type { Task, Worker } from "../types";

function worker(overrides: Partial<Worker> = {}): Worker {
  return {
    id: "w1",
    session_id: "s1",
    display_name: "Dev",
    status: "online",
    device_type: "desktop",
    browser: "Chrome",
    user_agent: "test",
    hardware_concurrency: 8,
    device_memory_gb: 8,
    gpu_available: false,
    benchmark_ms: 12,
    last_task_ms: null,
    last_seen_at: "2026-05-01T00:00:00Z",
    joined_at: "2026-05-01T00:00:00Z",
    left_at: null,
    socket_connected: true,
    missed_heartbeats: 0,
    paused: false,
    ...overrides,
  };
}

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "t1",
    job_id: "j1",
    status: "RUNNING",
    assigned_worker_id: "w1",
    attempt_number: 1,
    lease_expires_at: "2099-01-01T00:00:00Z",
    start: 0,
    end: 10,
    created_at: "2026-05-01T00:00:00Z",
    started_at: "2026-05-01T00:00:00Z",
    completed_at: null,
    result_id: null,
    attempts: [],
    checkpoint_step: 4,
    checkpoint_sum: 10,
    ...overrides,
  } as Task;
}

describe("ownerContributorState", () => {
  const now = Date.parse("2026-05-01T12:00:00Z"); // epoch ms

  it("maps online assigned workers to Online and Working", () => {
    expect(ownerContributorState(worker(), [task()], now)).toBe("Online and Working");
  });

  it("maps offline workers with open leases to Working Offline", () => {
    expect(
      ownerContributorState(worker({ status: "offline", socket_connected: false, missed_heartbeats: 3 }), [task()], now),
    ).toBe("Working Offline");
  });

  it("maps expired leases after disconnect to Recovery Required", () => {
    expect(
      ownerContributorState(
        worker({ status: "offline", socket_connected: false, missed_heartbeats: 5 }),
        [task({ lease_expires_at: "2020-01-01T00:00:00Z" })],
        now,
      ),
    ).toBe("Recovery Required");
  });

  it("maps left workers to Completed and idle offline to Disconnected", () => {
    expect(ownerContributorState(worker({ status: "left" }), [], now)).toBe("Completed");
    expect(ownerContributorState(worker({ status: "offline", socket_connected: false, missed_heartbeats: 2 }), [], now)).toBe(
      "Disconnected",
    );
  });
});
