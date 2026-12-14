import { ApiError, api } from "./api";
import type { ClaimedTask } from "./types";

const DB = "computelink-offline";
const STORE = "results";
const CHECKPOINTS = "checkpoints";

type QueuedResult = {
  id: string;
  task: ClaimedTask;
  workerId: string;
  token: string;
  value: number;
  elapsedMs: number;
};

type StoredCheckpoint = {
  workerId: string;
  task: ClaimedTask;
};

export type CheckpointSync = "none" | "sent" | "kept" | "dropped";

export function shouldDropQueuedResult(status: number): boolean {
  return status === 409 || status === 401;
}

export function workloadStoresCheckpoint(kind: string): boolean {
  return kind === "hash_chain" || kind === "sum_squares" || kind === "monte_carlo_pi";
}

function checkpointKey(workerId: string): string {
  return `computelink-checkpoint:${workerId}`;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
      if (!db.objectStoreNames.contains(CHECKPOINTS)) db.createObjectStore(CHECKPOINTS, { keyPath: "workerId" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function queueResult(item: QueuedResult): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function pendingResultCount(): Promise<number> {
  try {
    const db = await openDb();
    const count = await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).count();
      request.onsuccess = () => resolve(request.result as number);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return count;
  } catch {
    return 0;
  }
}

export async function drainResults(): Promise<number> {
  const db = await openDb();
  const rows = await new Promise<QueuedResult[]>((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const request = tx.objectStore(STORE).getAll();
    request.onsuccess = () => resolve(request.result as QueuedResult[]);
    request.onerror = () => reject(request.error);
  });
  let sent = 0;
  for (const row of rows) {
    try {
      await api.result(row.task, row.workerId, row.token, row.value, row.elapsedMs);
      sent += 1;
      await remove(db, row.id);
    } catch (error) {
      if (error instanceof ApiError && shouldDropQueuedResult(error.status)) {
        await remove(db, row.id);
      }
    }
  }
  db.close();
  return sent;
}

function remove(db: IDBDatabase, id: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveCheckpoint(workerId: string, task: ClaimedTask): Promise<void> {
  const row: StoredCheckpoint = { workerId, task };
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CHECKPOINTS, "readwrite");
      tx.objectStore(CHECKPOINTS).put(row);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    localStorage.removeItem(checkpointKey(workerId));
  } catch {
    // ponytail: localStorage only when IndexedDB throws. Upgrade is a working IndexedDB.
    localStorage.setItem(checkpointKey(workerId), JSON.stringify(task));
  }
}

export async function loadCheckpoint(workerId: string): Promise<ClaimedTask | null> {
  try {
    const db = await openDb();
    const row = await new Promise<StoredCheckpoint | undefined>((resolve, reject) => {
      const tx = db.transaction(CHECKPOINTS, "readonly");
      const request = tx.objectStore(CHECKPOINTS).get(workerId);
      request.onsuccess = () => resolve(request.result as StoredCheckpoint | undefined);
      request.onerror = () => reject(request.error);
    });
    db.close();
    if (row?.task) return row.task;
  } catch {
    // Fall through to the copy written when IndexedDB failed.
  }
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
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CHECKPOINTS, "readwrite");
      tx.objectStore(CHECKPOINTS).delete(workerId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // The localStorage copy is already gone.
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
