import type { ClaimedTask } from "./types";

export class Cancelled extends Error {
  constructor() {
    super("cancelled");
    this.name = "Cancelled";
  }
}

export type RunResult = { value: number; elapsed_ms: number; pixels?: Uint8Array };

export function runSumSquares(
  task: { start: number; end: number; checkpoint_step?: number; checkpoint_sum?: number },
  onProgress: (fraction: number) => void,
  onCheckpoint: (step: number, sum: number) => void,
  allowGpu = true,
): { promise: Promise<RunResult & { engine: string }>; cancel: () => void } {
  const worker = new Worker(new URL("./compute.worker.ts", import.meta.url), { type: "module" });
  let settled = false;
  let rejectPromise: (error: Error) => void = () => undefined;
  const promise = new Promise<RunResult & { engine: string }>((resolve, reject) => {
    rejectPromise = reject;
    worker.onmessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        fraction?: number;
        value?: number;
        elapsed_ms?: number;
        step?: number;
        sum?: number;
        engine?: string;
      };
      if (data.type === "progress" && typeof data.fraction === "number") {
        onProgress(data.fraction);
        return;
      }
      if (data.type === "checkpoint" && typeof data.step === "number" && typeof data.sum === "number") {
        onCheckpoint(data.step, data.sum);
        return;
      }
      if (data.type === "done" && typeof data.value === "number" && typeof data.elapsed_ms === "number") {
        settled = true;
        worker.terminate();
        resolve({ value: data.value, elapsed_ms: data.elapsed_ms, engine: data.engine ?? "cpu" });
      }
    };
    worker.onerror = () => {
      if (settled) return;
      settled = true;
      worker.terminate();
      reject(new Error("The browser worker failed before finishing the sum."));
    };
  });
  worker.postMessage({
    kind: "sum_squares",
    start: task.start,
    end: task.end,
    checkpointStep: task.checkpoint_step,
    checkpointSum: task.checkpoint_sum,
    allowGpu,
  });
  return {
    promise,
    cancel: () => {
      if (settled) return;
      settled = true;
      worker.terminate();
      rejectPromise(new Cancelled());
    },
  };
}

export function runHashChain(
  task: { start: number; end: number; seed: number; checkpoint_step?: number; checkpoint_sum?: number },
  onProgress: (fraction: number) => void,
  onCheckpoint?: (step: number, sum: number) => void,
): { promise: Promise<RunResult>; cancel: () => void } {
  const worker = new Worker(new URL("./compute.worker.ts", import.meta.url), { type: "module" });
  let settled = false;
  let rejectPromise: (error: Error) => void = () => undefined;
  const promise = new Promise<RunResult>((resolve, reject) => {
    rejectPromise = reject;
    worker.onmessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; fraction?: number; value?: number; elapsed_ms?: number; step?: number; sum?: number };
      if (data.type === "progress" && typeof data.fraction === "number") {
        onProgress(data.fraction);
        return;
      }
      if (data.type === "checkpoint" && typeof data.step === "number" && typeof data.sum === "number") {
        onCheckpoint?.(data.step, data.sum);
        return;
      }
      if (data.type === "done" && typeof data.value === "number" && typeof data.elapsed_ms === "number") {
        settled = true;
        worker.terminate();
        resolve({ value: data.value, elapsed_ms: data.elapsed_ms });
      }
    };
    worker.onerror = () => {
      if (settled) return;
      settled = true;
      worker.terminate();
      reject(new Error("The browser worker failed before finishing the range."));
    };
  });
  worker.postMessage({
    kind: "hash_chain",
    start: task.start,
    end: task.end,
    seed: task.seed,
    checkpointStep: task.checkpoint_step,
    checkpointSum: task.checkpoint_sum,
  });
  return {
    promise,
    cancel: () => {
      if (settled) return;
      settled = true;
      worker.terminate();
      rejectPromise(new Cancelled());
    },
  };
}

export function runMandelbrot(
  task: ClaimedTask,
  onProgress: (fraction: number) => void,
): { promise: Promise<RunResult>; cancel: () => void } {
  if (
    task.tile == null ||
    task.cols == null ||
    task.rows == null ||
    task.width == null ||
    task.height == null ||
    task.max_iter == null
  ) {
    return {
      promise: Promise.reject(new Error("The Mandelbrot task is missing its tile.")),
      cancel: () => undefined,
    };
  }
  const worker = new Worker(new URL("./compute.worker.ts", import.meta.url), { type: "module" });
  let settled = false;
  let rejectPromise: (error: Error) => void = () => undefined;
  const promise = new Promise<RunResult>((resolve, reject) => {
    rejectPromise = reject;
    worker.onmessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        fraction?: number;
        value?: number;
        elapsed_ms?: number;
        pixels?: Uint8Array;
      };
      if (data.type === "progress" && typeof data.fraction === "number") {
        onProgress(data.fraction);
        return;
      }
      if (data.type === "done" && typeof data.value === "number" && typeof data.elapsed_ms === "number") {
        settled = true;
        worker.terminate();
        resolve({ value: data.value, elapsed_ms: data.elapsed_ms, pixels: data.pixels });
      }
    };
    worker.onerror = () => {
      if (settled) return;
      settled = true;
      worker.terminate();
      reject(new Error("The browser worker failed before finishing the tile."));
    };
  });
  worker.postMessage({
    kind: "mandelbrot",
    tile: task.tile,
    cols: task.cols,
    rows: task.rows,
    width: task.width,
    height: task.height,
    maxIter: task.max_iter,
    zoom: task.zoom ?? 1,
  });
  return {
    promise,
    cancel: () => {
      if (settled) return;
      settled = true;
      worker.terminate();
      rejectPromise(new Cancelled());
    },
  };
}

export function runMonteCarloPi(
  task: { start: number; end: number; seed: number; checkpoint_step?: number; checkpoint_sum?: number },
  onProgress: (fraction: number) => void,
  onCheckpoint: (step: number, sum: number) => void,
): { promise: Promise<RunResult>; cancel: () => void } {
  const worker = new Worker(new URL("./compute.worker.ts", import.meta.url), { type: "module" });
  let settled = false;
  let rejectPromise: (error: Error) => void = () => undefined;
  const promise = new Promise<RunResult>((resolve, reject) => {
    rejectPromise = reject;
    worker.onmessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        fraction?: number;
        value?: number;
        elapsed_ms?: number;
        step?: number;
        sum?: number;
      };
      if (data.type === "progress" && typeof data.fraction === "number") {
        onProgress(data.fraction);
        return;
      }
      if (data.type === "checkpoint" && typeof data.step === "number" && typeof data.sum === "number") {
        onCheckpoint(data.step, data.sum);
        return;
      }
      if (data.type === "done" && typeof data.value === "number" && typeof data.elapsed_ms === "number") {
        settled = true;
        worker.terminate();
        resolve({ value: data.value, elapsed_ms: data.elapsed_ms });
      }
    };
    worker.onerror = () => {
      if (settled) return;
      settled = true;
      worker.terminate();
      reject(new Error("The browser worker failed before finishing Monte Carlo samples."));
    };
  });
  worker.postMessage({
    kind: "monte_carlo_pi",
    start: task.start,
    end: task.end,
    seed: task.seed,
    checkpointStep: task.checkpoint_step,
    checkpointSum: task.checkpoint_sum,
  });
  return {
    promise,
    cancel: () => {
      if (settled) return;
      settled = true;
      worker.terminate();
      rejectPromise(new Cancelled());
    },
  };
}

export function runLocalBaseline(spec: {
  width: number;
  height: number;
  max_iter: number;
  cols: number;
  rows: number;
  zoom?: number;
}): Promise<number> {
  const worker = new Worker(new URL("./compute.worker.ts", import.meta.url), { type: "module" });
  return new Promise((resolve, reject) => {
    worker.onmessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; elapsed_ms?: number };
      if (data.type === "done" && typeof data.elapsed_ms === "number") {
        worker.terminate();
        resolve(data.elapsed_ms);
      }
    };
    worker.onerror = () => {
      worker.terminate();
      reject(new Error("The local baseline failed."));
    };
    worker.postMessage({
      kind: "baseline",
      width: spec.width,
      height: spec.height,
      maxIter: spec.max_iter,
      cols: spec.cols,
      rows: spec.rows,
      zoom: spec.zoom ?? 1,
    });
  });
}
