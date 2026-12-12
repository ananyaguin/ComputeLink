import type { ClaimedTask } from "./types";

const MASTER_KEY = "swarm-ai-master";
const ACCOUNT_KEY = "computelink-account";

export type Account = {
  id: string;
  email: string;
  displayName: string;
  token: string;
};

export type MasterCreds = {
  sessionId: string;
  masterToken: string;
  joinUrl: string;
};

export type WorkerCreds = {
  sessionId: string;
  workerId: string;
  workerToken: string;
  displayName: string;
  heartbeatIntervalS: number;
  benchmarkIters: number;
  benchmarkDone: boolean;
  benchmarkMs: number | null;
  hardwareConcurrency: number | null;
  deviceMemoryGb: number | null;
  browser: string;
  deviceType: string;
};

function read<T>(storage: Storage, key: string): T | null {
  const raw = storage.getItem(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function loadMaster(): MasterCreds | null {
  const parsed = read<MasterCreds>(localStorage, MASTER_KEY);
  if (!parsed?.sessionId || !parsed.masterToken) return null;
  return { ...parsed, joinUrl: parsed.joinUrl ?? "" };
}

export function saveMaster(creds: MasterCreds): void {
  localStorage.setItem(MASTER_KEY, JSON.stringify(creds));
}

export function clearMaster(): void {
  localStorage.removeItem(MASTER_KEY);
}

export function loadAccount(): Account | null {
  const parsed = read<Account>(localStorage, ACCOUNT_KEY);
  if (!parsed?.id || !parsed.token || !parsed.email) return null;
  return parsed;
}

export function saveAccount(account: Account): void {
  localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account));
}

export function clearAccount(): void {
  localStorage.removeItem(ACCOUNT_KEY);
}

function workerKey(sessionId: string): string {
  return `swarm-ai-worker:${sessionId}`;
}

export function loadWorker(sessionId: string): WorkerCreds | null {
  const parsed = read<WorkerCreds>(sessionStorage, workerKey(sessionId));
  if (!parsed?.workerId || !parsed.workerToken) return null;
  return parsed;
}

export function saveWorker(creds: WorkerCreds): void {
  sessionStorage.setItem(workerKey(creds.sessionId), JSON.stringify(creds));
}

export function clearWorker(sessionId: string): void {
  sessionStorage.removeItem(workerKey(sessionId));
}

function taskKey(workerId: string): string {
  return `swarm-ai-task:${workerId}`;
}

export function loadTask(workerId: string): ClaimedTask | null {
  return read<ClaimedTask>(sessionStorage, taskKey(workerId));
}

export function saveTask(workerId: string, task: ClaimedTask): void {
  sessionStorage.setItem(taskKey(workerId), JSON.stringify(task));
}

export function clearTask(workerId: string): void {
  sessionStorage.removeItem(taskKey(workerId));
}

const PREFS_KEY = "computelink-worker-prefs";

export type WorkerPrefs = { gpu: boolean; background: boolean };

export function loadWorkerPrefs(): WorkerPrefs {
  const parsed = read<WorkerPrefs>(localStorage, PREFS_KEY);
  return { gpu: parsed?.gpu !== false, background: parsed?.background !== false };
}

export function saveWorkerPrefs(prefs: WorkerPrefs): void {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}
