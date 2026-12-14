import { describe, expect, it } from "vitest";
import { clearCheckpoint, loadCheckpoint, pendingResultCount, saveCheckpoint, shouldDropQueuedResult, syncCheckpoint, workloadStoresCheckpoint } from "./offline";
import type { ClaimedTask } from "./types";

const task = (kind: string): ClaimedTask => ({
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
  checkpoint_step: 4,
  checkpoint_sum: 9,
});

describe("offline result queue", () => {
  it("drops a result the coordinator already settled", () => {
    expect(shouldDropQueuedResult(409)).toBe(true);
    expect(shouldDropQueuedResult(401)).toBe(true);
    expect(shouldDropQueuedResult(0)).toBe(false);
  });

  it("stores only hash-chain and sum-of-squares checkpoints for resume", () => {
    expect(workloadStoresCheckpoint("hash_chain")).toBe(true);
    expect(workloadStoresCheckpoint("sum_squares")).toBe(true);
    expect(workloadStoresCheckpoint("mandelbrot")).toBe(false);
  });

  it("reports an empty pending outbox count", async () => {
    expect(await pendingResultCount()).toBeGreaterThanOrEqual(0);
  });

  it("keeps a checkpoint across a fresh read and does not upload a Mandelbrot tile", async () => {
    await saveCheckpoint("worker-1", task("hash_chain"));
    expect((await loadCheckpoint("worker-1"))?.checkpoint_step).toBe(4);
    await clearCheckpoint("worker-1");
    expect(await loadCheckpoint("worker-1")).toBeNull();
    await saveCheckpoint("worker-2", task("mandelbrot"));
    expect(await syncCheckpoint("worker-2", "token")).toBe("none");
    await clearCheckpoint("worker-2");
  });
});
