import type { ImageOp } from "./imageOps";
import type { ClaimedTask } from "./types";
import { processVideoSegment, type VideoOp } from "./videoProcess";
import { backendOrigin } from "./origin";

export class Cancelled extends Error {
  constructor() {
    super("cancelled");
    this.name = "Cancelled";
  }
}

export type RunResult = { value: number; elapsed_ms: number; pixels?: Uint8Array; engine?: string };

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

export function runRender3d(
  task: ClaimedTask,
  onProgress: (fraction: number) => void,
): { promise: Promise<RunResult>; cancel: () => void } {
  if (
    task.tile == null ||
    task.cols == null ||
    task.rows == null ||
    task.width == null ||
    task.height == null
  ) {
    return {
      promise: Promise.reject(new Error("The 3D render task is missing its tile.")),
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
      reject(new Error("The browser worker failed before finishing the 3D tile."));
    };
  });
  worker.postMessage({
    kind: "render_3d",
    tile: task.tile,
    cols: task.cols,
    rows: task.rows,
    width: task.width,
    height: task.height,
    samples: task.samples ?? 1,
    scene: task.scene ?? "default",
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

export function runImageProcessing(
  task: ClaimedTask,
  workerId: string,
  workerToken: string,
  onProgress: (fraction: number) => void,
): { promise: Promise<RunResult>; cancel: () => void } {
  if (
    !task.asset_id ||
    task.x0 == null ||
    task.y0 == null ||
    task.x1 == null ||
    task.y1 == null ||
    task.width == null ||
    task.height == null
  ) {
    return {
      promise: Promise.reject(new Error("The image task is missing tile or asset data.")),
      cancel: () => undefined,
    };
  }
  let settled = false;
  let worker: Worker | null = null;
  let rejectPromise: (error: Error) => void = () => undefined;
  const promise = (async () => {
    const response = await fetch(`${backendOrigin()}/api/assets/${task.asset_id}`, {
      headers: {
        "X-Worker-Id": workerId,
        "X-Worker-Token": workerToken,
      },
    });
    if (!response.ok) throw new Error("Could not download the assigned image tile source.");
    const blob = await response.blob();
    const bitmap = await createImageBitmap(blob);
    let image: ImageData;
    if (typeof OffscreenCanvas !== "undefined") {
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("OffscreenCanvas is unavailable in this browser.");
      ctx.drawImage(bitmap, 0, 0);
      image = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    } else {
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas is unavailable in this browser.");
      ctx.drawImage(bitmap, 0, 0);
      image = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    }
    bitmap.close();
    return await new Promise<RunResult>((resolve, reject) => {
      rejectPromise = reject;
      worker = new Worker(new URL("./compute.worker.ts", import.meta.url), { type: "module" });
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
          worker?.terminate();
          resolve({ value: data.value, elapsed_ms: data.elapsed_ms, pixels: data.pixels });
        }
      };
      worker.onerror = () => {
        if (settled) return;
        settled = true;
        worker?.terminate();
        reject(new Error("The browser worker failed before finishing the image tile."));
      };
      worker.postMessage({
        kind: "image_processing",
        rgba: image.data,
        fullWidth: image.width,
        fullHeight: image.height,
        x0: task.x0,
        y0: task.y0,
        x1: task.x1,
        y1: task.y1,
        overlap: task.overlap ?? 0,
        operation: (task.operation as ImageOp) || "grayscale",
      });
    });
  })();
  return {
    promise,
    cancel: () => {
      if (settled) return;
      settled = true;
      worker?.terminate();
      rejectPromise(new Cancelled());
    },
  };
}

export function runVideoProcessing(
  task: ClaimedTask,
  workerId: string,
  workerToken: string,
  onProgress: (fraction: number) => void,
): { promise: Promise<RunResult>; cancel: () => void } {
  if (!task.asset_id || task.width == null || task.height == null) {
    return {
      promise: Promise.reject(new Error("The video task is missing asset data.")),
      cancel: () => undefined,
    };
  }
  let cancelled = false;
  const promise = processVideoSegment({
    assetId: task.asset_id,
    workerId,
    workerToken,
    start: task.start,
    end: task.end,
    fps: task.fps ?? 2,
    width: task.width,
    height: task.height,
    operation: (task.operation as VideoOp) || "grayscale",
    onProgress: (fraction) => {
      if (!cancelled) onProgress(fraction);
    },
  }).then((result) => {
    if (cancelled) throw new Cancelled();
    return { value: result.value, elapsed_ms: result.elapsed_ms, pixels: result.pixels };
  });
  return {
    promise,
    cancel: () => {
      cancelled = true;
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
