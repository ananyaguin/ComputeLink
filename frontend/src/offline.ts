import { ApiError, api } from "./api";
import type { ClaimedTask } from "./types";

const DB = "computelink-offline";
const STORE = "results";

type QueuedResult = {
  id: string;
  task: ClaimedTask;
  workerId: string;
  token: string;
  value: number;
  elapsedMs: number;
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function shouldDropQueuedResult(status: number): boolean {
  return status === 409 || status === 401;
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
