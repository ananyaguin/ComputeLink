import "fake-indexeddb/auto";
import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  clearCheckpoint,
  discardLocalWork,
  drainResults,
  getRecoverySnapshot,
  loadCheckpoint,
  pendingResultCount,
  queueResult,
  recordLocalChunk,
  saveActiveWork,
  saveCheckpoint,
  shouldDropQueuedResult,
  syncCheckpoint,
  tryAcquireWorkLock,
  releaseWorkLock,
  workloadPersistsCompletedUnit,
  workloadStoresCheckpoint,
} from "./offline";
import type { ClaimedTask } from "./types";
import { api } from "./api";

vi.mock("./api", () => ({
  api: {
    result: vi.fn(),
    checkpoint: vi.fn(),
  },
  ApiError: class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
  encodePixels: (pixels: Uint8Array) => {
    let binary = "";
    for (let i = 0; i < pixels.length; i += 1) binary += String.fromCharCode(pixels[i]!);
    return btoa(binary);
  },
}));

const task = (kind: string, overrides: Partial<ClaimedTask> = {}): ClaimedTask => ({
  task_id: "task-" + kind,
  job_id: "job-1",
  attempt_id: "attempt-" + kind,
  attempt_number: 1,
  lease_token: "lease",
  lease_expires_at: "2099-01-01T00:00:00Z",
  kind,
  start: 0,
  end: 10,
  seed: 1,
  checkpoint_step: 4,
  checkpoint_sum: 9,
  ...overrides,
});

describe("offline result queue and recovery", () => {
  beforeEach(() => {
    vi.mocked(api.result).mockReset();
    vi.mocked(api.checkpoint).mockReset();
  });

  it("drops a result the coordinator already settled", () => {
    expect(shouldDropQueuedResult(409)).toBe(true);
    expect(shouldDropQueuedResult(401)).toBe(true);
    expect(shouldDropQueuedResult(0)).toBe(false);
  });

  it("classifies workload checkpoint and unit persistence", () => {
    expect(workloadStoresCheckpoint("hash_chain")).toBe(true);
    expect(workloadStoresCheckpoint("sum_squares")).toBe(true);
    expect(workloadStoresCheckpoint("monte_carlo_pi")).toBe(true);
    expect(workloadStoresCheckpoint("mandelbrot")).toBe(false);
    expect(workloadStoresCheckpoint("render_3d")).toBe(false);
    expect(workloadPersistsCompletedUnit("render_3d")).toBe(true);
    expect(workloadPersistsCompletedUnit("image_processing")).toBe(true);
    expect(workloadPersistsCompletedUnit("video_processing")).toBe(true);
  });

  it("keeps a checkpoint across a fresh read and does not upload a Mandelbrot tile checkpoint", async () => {
    await saveCheckpoint("worker-1", task("hash_chain"));
    expect((await loadCheckpoint("worker-1"))?.checkpoint_step).toBe(4);
    await clearCheckpoint("worker-1");
    expect(await loadCheckpoint("worker-1")).toBeNull();
    await saveCheckpoint("worker-2", task("mandelbrot"));
    expect(await syncCheckpoint("worker-2", "token")).toBe("none");
    await clearCheckpoint("worker-2");
  });

  it("saves completed chunks before a simulated disconnect and recovers after restart", async () => {
    const workerId = "worker-recover";
    await discardLocalWork(workerId);
    const math = task("sum_squares", { attempt_id: "att-recover", checkpoint_step: 6, checkpoint_sum: 91 });
    await saveCheckpoint(workerId, math);
    await recordLocalChunk(workerId);
    await recordLocalChunk(workerId);
    const snapshot = await getRecoverySnapshot(workerId);
    expect(snapshot.available).toBe(true);
    expect(snapshot.message).toContain("previous session");
    expect(snapshot.completedUnits).toBe(6);
    expect(snapshot.localChunks).toBeGreaterThanOrEqual(2);
    expect(snapshot.task?.task_id).toBe(math.task_id);
    await discardLocalWork(workerId);
  });

  it("queues finished tile results with pixels and drains after connectivity returns", async () => {
    const workerId = "worker-sync";
    await discardLocalWork(workerId);
    const tile = task("render_3d", { attempt_id: "att-tile", checkpoint_step: undefined, checkpoint_sum: undefined });
    vi.mocked(api.result).mockResolvedValue({ valid: true, status: "ok", task_id: tile.task_id, reason: "" });
    await queueResult({
      id: tile.attempt_id,
      task: tile,
      workerId,
      token: "tok",
      value: 42,
      elapsedMs: 12,
      pixels: new Uint8Array([1, 2, 3, 4]),
    });
    expect(await pendingResultCount(workerId)).toBe(1);
    const before = await getRecoverySnapshot(workerId);
    expect(before.pendingResults).toBe(1);
    const outcome = await drainResults({ workerId, maxRounds: 2 });
    expect(outcome.sent).toBe(1);
    expect(outcome.remaining).toBe(0);
    expect(await pendingResultCount(workerId)).toBe(0);
    expect(vi.mocked(api.result)).toHaveBeenCalled();
    await discardLocalWork(workerId);
  });

  it("keeps queued results on temporary failure and drops duplicates after 409", async () => {
    const { ApiError } = await import("./api");
    const workerId = "worker-dup";
    await discardLocalWork(workerId);
    const row = task("video_processing", { attempt_id: "att-dup" });
    vi.mocked(api.result)
      .mockRejectedValueOnce(new ApiError(0, "network down"))
      .mockRejectedValueOnce(new ApiError(409, "already completed"));
    await queueResult({
      id: row.attempt_id,
      task: row,
      workerId,
      token: "tok",
      value: 7,
      elapsedMs: 3,
    });
    const failed = await drainResults({ workerId, maxRounds: 1 });
    expect(failed.failed).toBeGreaterThanOrEqual(1);
    expect(await pendingResultCount(workerId)).toBe(1);
    const dropped = await drainResults({ workerId, maxRounds: 2 });
    expect(dropped.remaining).toBe(0);
    await discardLocalWork(workerId);
  });

  it("guards multi-tab task execution with a work lock", async () => {
    const workerId = "worker-lock";
    expect(await tryAcquireWorkLock(workerId, "tab-a")).toBe(true);
    expect(await tryAcquireWorkLock(workerId, "tab-b")).toBe(false);
    releaseWorkLock(workerId, "tab-a");
    expect(await tryAcquireWorkLock(workerId, "tab-b")).toBe(true);
    releaseWorkLock(workerId, "tab-b");
  });

  it("records active work for all four primary workloads", async () => {
    const kinds = ["monte_carlo_pi", "render_3d", "image_processing", "video_processing"] as const;
    for (const kind of kinds) {
      const workerId = `worker-${kind}`;
      await discardLocalWork(workerId);
      const claimed = task(kind, { attempt_id: `att-${kind}`, checkpoint_step: kind === "monte_carlo_pi" ? 3 : undefined });
      await saveActiveWork({
        workerId,
        task: claimed,
        jobName: kind,
        savedAt: new Date().toISOString(),
        completedUnits: kind === "monte_carlo_pi" ? 3 : 0,
        nextUnit: kind === "monte_carlo_pi" ? 3 : claimed.start,
        localChunks: 1,
        lastCheckpointAt: new Date().toISOString(),
      });
      const snap = await getRecoverySnapshot(workerId);
      expect(snap.available).toBe(true);
      expect(snap.jobName).toBe(kind);
      await discardLocalWork(workerId);
    }
  });

  it("surfaces browser storage quota failures from queueResult", async () => {
    const openSpy = vi.spyOn(indexedDB, "open").mockImplementation(() => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    });
    await expect(
      queueResult({
        id: "quota-attempt",
        task: task("hash_chain", { attempt_id: "quota-attempt" }),
        workerId: "worker-quota",
        token: "tok",
        value: 1,
        elapsedMs: 1,
      }),
    ).rejects.toThrow(/storage is full|QuotaExceeded|quota/i);
    openSpy.mockRestore();
  });
});
