import { ApiError, api, encodePixels } from "./api";
import type { ClaimedTask } from "./types";

const DB = "computelink-offline";
const STORE = "results";
const CHECKPOINTS = "checkpoints";
const ACTIVE = "active_work";
const SYNC = "sync_meta";
const DB_VERSION = 3;

export type QueuedResult = {
  id: string;
  task: ClaimedTask;
  workerId: string;
  token: string;
  value: number;
  elapsedMs: number;
  pixelsBase64?: string;
  idempotencyKey: string;
  createdAt: string;
  attempts: number;
  lastError?: string;
};

type StoredCheckpoint = {
  workerId: string;
  task: ClaimedTask;
  savedAt: string;
  localVersion: number;
  completedUnits: number;
  nextUnit: number;
};

export type ActiveWork = {
  workerId: string;
  task: ClaimedTask;
  jobName: string;
  savedAt: string;
  completedUnits: number;
  nextUnit: number;
  localChunks: number;
  lastCheckpointAt: string | null;
};

export type SyncStats = {
  workerId: string;
  pending: number;
  synced: number;
  failed: number;
  lastSyncAt: string | null;
  lastError: string | null;
};

export type RecoverySnapshot = {
  available: boolean;
  task: ClaimedTask | null;
  jobName: string;
  lastCheckpointAt: string | null;
  completedUnits: number;
  pendingResults: number;
  localChunks: number;
  message: string;
};

export type CheckpointSync = "none" | "sent" | "kept" | "dropped";

export type DrainOutcome = {
  sent: number;
  failed: number;
  remaining: number;
};

export function shouldDropQueuedResult(status: number): boolean {
  return status === 409 || status === 401;
}

/** Workloads that store portable mid-task state (step + accumulator). */
export function workloadStoresCheckpoint(kind: string): boolean {
  return kind === "hash_chain" || kind === "sum_squares" || kind === "monte_carlo_pi";
}

/** Tile/segment workloads: whole task is one independent unit; persist finished outputs in the outbox. */
export function workloadPersistsCompletedUnit(kind: string): boolean {
  return (
    workloadStoresCheckpoint(kind) ||
    kind === "mandelbrot" ||
    kind === "render_3d" ||
    kind === "image_processing" ||
    kind === "video_processing"
  );
}

function checkpointKey(workerId: string): string {
  return `computelink-checkpoint:${workerId}`;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
      if (!db.objectStoreNames.contains(CHECKPOINTS)) db.createObjectStore(CHECKPOINTS, { keyPath: "workerId" });
      if (!db.objectStoreNames.contains(ACTIVE)) db.createObjectStore(ACTIVE, { keyPath: "workerId" });
      if (!db.objectStoreNames.contains(SYNC)) db.createObjectStore(SYNC, { keyPath: "workerId" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
  });
}

async function withStore<T>(
  store: string,
  mode: IDBTransactionMode,
  run: (objectStore: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | void> {
  const db = await openDb();
  try {
    return await new Promise<T | void>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const objectStore = tx.objectStore(store);
      const request = run(objectStore);
      tx.oncomplete = () => {
        if (request) resolve(request.result as T);
        else resolve();
      };
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    });
  } finally {
    db.close();
  }
}

function isQuotaError(error: unknown): boolean {
  return error instanceof DOMException && (error.name === "QuotaExceededError" || error.code === 22);
}

export async function queueResult(item: {
  id: string;
  task: ClaimedTask;
  workerId: string;
  token: string;
  value: number;
  elapsedMs: number;
  pixels?: Uint8Array;
}): Promise<void> {
  const row: QueuedResult = {
    id: item.id,
    task: item.task,
    workerId: item.workerId,
    token: item.token,
    value: item.value,
    elapsedMs: item.elapsedMs,
    pixelsBase64: item.pixels ? encodePixels(item.pixels) : undefined,
    idempotencyKey: item.id,
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
  try {
    await withStore(STORE, "readwrite", (store) => {
      store.put(row);
    });
    await recordLocalChunk(item.workerId);
    await touchSyncStats(item.workerId, { pendingDelta: 1 });
  } catch (error) {
    if (isQuotaError(error)) {
      throw new Error("Browser storage is full. Free space or sync pending results before continuing.");
    }
    throw error;
  }
}

export async function pendingResultCount(workerId?: string): Promise<number> {
  try {
    const rows = await listPendingResults();
    if (!workerId) return rows.length;
    return rows.filter((row) => row.workerId === workerId).length;
  } catch {
    return 0;
  }
}

export async function listPendingResults(): Promise<QueuedResult[]> {
  try {
    const db = await openDb();
    const rows = await new Promise<QueuedResult[]>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).getAll();
      request.onsuccess = () => resolve((request.result as QueuedResult[]) ?? []);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return rows;
  } catch {
    return [];
  }
}

function decodePixels(base64?: string): Uint8Array | undefined {
  if (!base64) return undefined;
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function backoffMs(attempt: number): number {
  const base = Math.min(30_000, 500 * 2 ** Math.max(0, attempt));
  const jitter = Math.floor(Math.random() * 250);
  return base + jitter;
}

/** Upload queued results with exponential backoff. Confirmed rows are deleted only after acknowledgement. */
export async function drainResults(options?: { maxRounds?: number; workerId?: string }): Promise<DrainOutcome> {
  const maxRounds = options?.maxRounds ?? 4;
  let sent = 0;
  let failed = 0;
  for (let round = 0; round < maxRounds; round += 1) {
    const rows = (await listPendingResults()).filter((row) => !options?.workerId || row.workerId === options.workerId);
    if (rows.length === 0) break;
    let progressed = false;
    for (const row of rows) {
      try {
        const pixels = decodePixels(row.pixelsBase64);
        await api.result(row.task, row.workerId, row.token, row.value, row.elapsedMs, pixels);
        await removeResult(row.id);
        sent += 1;
        progressed = true;
        await touchSyncStats(row.workerId, { pendingDelta: -1, syncedDelta: 1, clearError: true });
      } catch (error) {
        if (error instanceof ApiError && shouldDropQueuedResult(error.status)) {
          await removeResult(row.id);
          progressed = true;
          await touchSyncStats(row.workerId, { pendingDelta: -1, clearError: true });
          continue;
        }
        failed += 1;
        const attempts = (row.attempts ?? 0) + 1;
        const message = error instanceof Error ? error.message : "Synchronization failed";
        await updateQueuedAttempt(row.id, attempts, message);
        await touchSyncStats(row.workerId, { failedDelta: 1, lastError: message });
        await sleep(backoffMs(attempts));
      }
    }
    if (!progressed) break;
  }
  const remaining = await pendingResultCount(options?.workerId);
  return { sent, failed, remaining };
}

async function removeResult(id: string): Promise<void> {
  await withStore(STORE, "readwrite", (store) => {
    store.delete(id);
  });
}

async function updateQueuedAttempt(id: string, attempts: number, lastError: string): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const get = store.get(id);
      get.onsuccess = () => {
        const row = get.result as QueuedResult | undefined;
        if (row) {
          row.attempts = attempts;
          row.lastError = lastError;
          store.put(row);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function saveCheckpoint(workerId: string, task: ClaimedTask): Promise<void> {
  const completedUnits = Math.max(0, (task.checkpoint_step ?? task.start) - task.start);
  const nextUnit = task.checkpoint_step ?? task.start;
  const previous = await loadCheckpointRecord(workerId);
  const localVersion = (previous?.localVersion ?? 0) + 1;
  const row: StoredCheckpoint = {
    workerId,
    task,
    savedAt: new Date().toISOString(),
    localVersion,
    completedUnits,
    nextUnit,
  };
  try {
    await withStore(CHECKPOINTS, "readwrite", (store) => {
      store.put(row);
    });
    localStorage.removeItem(checkpointKey(workerId));
    await saveActiveWork({
      workerId,
      task,
      jobName: (await loadActiveWork(workerId))?.jobName ?? task.kind,
      savedAt: row.savedAt,
      completedUnits,
      nextUnit,
      localChunks: (await loadActiveWork(workerId))?.localChunks ?? 0,
      lastCheckpointAt: row.savedAt,
    });
  } catch (error) {
    if (isQuotaError(error)) {
      localStorage.setItem(checkpointKey(workerId), JSON.stringify(task));
      return;
    }
    localStorage.setItem(checkpointKey(workerId), JSON.stringify(task));
  }
}

async function loadCheckpointRecord(workerId: string): Promise<StoredCheckpoint | null> {
  try {
    const db = await openDb();
    const row = await new Promise<StoredCheckpoint | undefined>((resolve, reject) => {
      const tx = db.transaction(CHECKPOINTS, "readonly");
      const request = tx.objectStore(CHECKPOINTS).get(workerId);
      request.onsuccess = () => resolve(request.result as StoredCheckpoint | undefined);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return row ?? null;
  } catch {
    return null;
  }
}

export async function loadCheckpoint(workerId: string): Promise<ClaimedTask | null> {
  const row = await loadCheckpointRecord(workerId);
  if (row?.task) return row.task;
  const raw = localStorage.getItem(checkpointKey(workerId));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ClaimedTask;
  } catch {
    return null;
  }
}

export async function clearCheckpoint(workerId: string): Promise<void> {
  localStorage.removeItem(checkpointKey(workerId));
  try {
    await withStore(CHECKPOINTS, "readwrite", (store) => {
      store.delete(workerId);
    });
  } catch {
    // localStorage already cleared
  }
}

export async function syncCheckpoint(workerId: string, token: string): Promise<CheckpointSync> {
  const task = await loadCheckpoint(workerId);
  if (!task || task.checkpoint_step == null || task.checkpoint_sum == null) return "none";
  if (!workloadStoresCheckpoint(task.kind)) return "none";
  try {
    await api.checkpoint(task, workerId, token, task.checkpoint_step, task.checkpoint_sum);
    return "sent";
  } catch (error) {
    if (error instanceof ApiError && (error.status === 409 || error.status === 401 || error.status === 400)) {
      return "dropped";
    }
    return "kept";
  }
}

export async function saveActiveWork(work: ActiveWork): Promise<void> {
  try {
    await withStore(ACTIVE, "readwrite", (store) => {
      store.put(work);
    });
  } catch (error) {
    if (isQuotaError(error)) {
      throw new Error("Browser storage is full. Free space before saving progress.");
    }
  }
}

export async function loadActiveWork(workerId: string): Promise<ActiveWork | null> {
  try {
    const db = await openDb();
    const row = await new Promise<ActiveWork | undefined>((resolve, reject) => {
      const tx = db.transaction(ACTIVE, "readonly");
      const request = tx.objectStore(ACTIVE).get(workerId);
      request.onsuccess = () => resolve(request.result as ActiveWork | undefined);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return row ?? null;
  } catch {
    return null;
  }
}

export async function clearActiveWork(workerId: string): Promise<void> {
  try {
    await withStore(ACTIVE, "readwrite", (store) => {
      store.delete(workerId);
    });
  } catch {
    // ignore
  }
}

/** Count a completed local chunk/checkpoint for recovery UI. */
export async function recordLocalChunk(workerId: string): Promise<void> {
  const current = await loadActiveWork(workerId);
  if (!current) return;
  await saveActiveWork({
    ...current,
    localChunks: current.localChunks + 1,
    savedAt: new Date().toISOString(),
    lastCheckpointAt: new Date().toISOString(),
  });
}

async function touchSyncStats(
  workerId: string,
  delta: { pendingDelta?: number; syncedDelta?: number; failedDelta?: number; lastError?: string; clearError?: boolean },
): Promise<void> {
  const current = (await getSyncStats(workerId)) ?? {
    workerId,
    pending: 0,
    synced: 0,
    failed: 0,
    lastSyncAt: null,
    lastError: null,
  };
  const next: SyncStats = {
    ...current,
    pending: Math.max(0, current.pending + (delta.pendingDelta ?? 0)),
    synced: Math.max(0, current.synced + (delta.syncedDelta ?? 0)),
    failed: Math.max(0, current.failed + (delta.failedDelta ?? 0)),
    lastSyncAt: delta.syncedDelta || delta.pendingDelta === -1 ? new Date().toISOString() : current.lastSyncAt,
    lastError: delta.clearError ? null : (delta.lastError ?? current.lastError),
  };
  try {
    await withStore(SYNC, "readwrite", (store) => {
      store.put(next);
    });
  } catch {
    // sync meta is best-effort
  }
}

export async function getSyncStats(workerId: string): Promise<SyncStats | null> {
  try {
    const db = await openDb();
    const row = await new Promise<SyncStats | undefined>((resolve, reject) => {
      const tx = db.transaction(SYNC, "readonly");
      const request = tx.objectStore(SYNC).get(workerId);
      request.onsuccess = () => resolve(request.result as SyncStats | undefined);
      request.onerror = () => reject(request.error);
    });
    db.close();
    if (row) {
      const pending = await pendingResultCount(workerId);
      return { ...row, pending };
    }
    const pending = await pendingResultCount(workerId);
    return { workerId, pending, synced: 0, failed: 0, lastSyncAt: null, lastError: null };
  } catch {
    return null;
  }
}

export async function getRecoverySnapshot(workerId: string): Promise<RecoverySnapshot> {
  const active = await loadActiveWork(workerId);
  const checkpoint = await loadCheckpoint(workerId);
  const pendingRows = (await listPendingResults()).filter((row) => row.workerId === workerId);
  const pending = pendingRows.length;
  const task = active?.task ?? checkpoint ?? pendingRows[0]?.task ?? null;
  const available = Boolean(task) || pending > 0;
  const completedUnits =
    active?.completedUnits ??
    (checkpoint ? Math.max(0, (checkpoint.checkpoint_step ?? checkpoint.start) - checkpoint.start) : 0);
  return {
    available,
    task,
    jobName: active?.jobName ?? task?.kind ?? "",
    lastCheckpointAt: active?.lastCheckpointAt ?? null,
    completedUnits,
    pendingResults: pending,
    localChunks: active?.localChunks ?? pending,
    message: available
      ? "We found saved work from your previous session. Your completed progress is available."
      : "",
  };
}

/** Discard only local pending data. Server-confirmed results are untouched. */
export async function discardLocalWork(workerId: string): Promise<void> {
  const rows = (await listPendingResults()).filter((row) => row.workerId === workerId);
  for (const row of rows) {
    await removeResult(row.id);
  }
  await clearCheckpoint(workerId);
  await clearActiveWork(workerId);
  await withStore(SYNC, "readwrite", (store) => {
    store.put({
      workerId,
      pending: 0,
      synced: 0,
      failed: 0,
      lastSyncAt: new Date().toISOString(),
      lastError: null,
    } satisfies SyncStats);
  });
}

/** Multi-tab guard: only one tab should execute a claimed task. */
export async function tryAcquireWorkLock(workerId: string, tabId: string): Promise<boolean> {
  const key = `computelink-work-lock:${workerId}`;
  const now = Date.now();
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as { tabId: string; at: number };
      if (parsed.tabId !== tabId && now - parsed.at < 15_000) return false;
    }
    localStorage.setItem(key, JSON.stringify({ tabId, at: now }));
    return true;
  } catch {
    return true;
  }
}

export function refreshWorkLock(workerId: string, tabId: string): void {
  try {
    localStorage.setItem(`computelink-work-lock:${workerId}`, JSON.stringify({ tabId, at: Date.now() }));
  } catch {
    // ignore
  }
}

export function releaseWorkLock(workerId: string, tabId: string): void {
  try {
    const key = `computelink-work-lock:${workerId}`;
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { tabId: string };
    if (parsed.tabId === tabId) localStorage.removeItem(key);
  } catch {
    // ignore
  }
}
