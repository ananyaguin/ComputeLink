import type { DeviceInfo } from "./device";
import type { Offer } from "./types";

export type TaskMemoryEstimate = {
  estimatedMb: number | null;
  confidence: "job_requirement" | "workload_estimate" | "unknown";
  detail: string;
};

export type TaskBudget = {
  estimatedMb: number | null;
  method: string;
};

export type MemoryCompatibility = "suitable" | "caution" | "insufficient" | "unknown";

export type MemoryPreflight = {
  deviceMemoryGb: number | null;
  jsHeapUsedMb: number | null;
  jsHeapLimitMb: number | null;
  memorySource: DeviceInfo["memory_source"];
  task: TaskMemoryEstimate;
  budget: TaskBudget;
  compatibility: MemoryCompatibility;
  warning: string | null;
};

/** Derive a defensible per-task memory estimate from offer metadata (never invent exact free RAM). */
export function estimateTaskMemoryMb(offer: Offer | null | undefined): TaskMemoryEstimate {
  if (!offer) {
    return {
      estimatedMb: null,
      confidence: "unknown",
      detail: "Select a job to estimate task memory.",
    };
  }
  if (offer.min_memory_gb != null && offer.min_memory_gb > 0) {
    return {
      estimatedMb: Math.round(offer.min_memory_gb * 1024),
      confidence: "job_requirement",
      detail: `Coordinator job hint · min_memory_gb=${offer.min_memory_gb}`,
    };
  }
  switch (offer.kind) {
    case "hash_chain":
    case "sum_squares":
    case "monte_carlo_pi":
      return {
        estimatedMb: 32,
        confidence: "workload_estimate",
        detail: "Small numeric working set and checkpoints (estimate).",
      };
    case "record_review":
      return {
        estimatedMb: 16,
        confidence: "workload_estimate",
        detail: "Text buffers for human review (estimate).",
      };
    case "mandelbrot":
    case "render_3d":
      return {
        estimatedMb: 256,
        confidence: "workload_estimate",
        detail: "Typical tile RGB buffer; exact size depends on tile dimensions at claim time.",
      };
    case "image_processing":
      return {
        estimatedMb: 512,
        confidence: "workload_estimate",
        detail: "Image decode + process buffers; grows with asset and tile size.",
      };
    case "video_processing":
      return {
        estimatedMb: 768,
        confidence: "workload_estimate",
        detail: "Frame decode buffers; varies with segment length and resolution.",
      };
    default:
      return {
        estimatedMb: null,
        confidence: "unknown",
        detail: "No reliable memory model for this workload yet.",
      };
  }
}

/**
 * Estimated memory available for ComputeLink work in this browser tab.
 * Prefers Chromium heap headroom; otherwise a conservative share of deviceMemory.
 * This is not OS free RAM.
 */
export function estimateTaskBudgetMb(device: DeviceInfo): TaskBudget {
  if (device.js_heap_limit_mb != null && device.js_heap_mb != null) {
    const headroom = Math.max(0, Math.round(device.js_heap_limit_mb - device.js_heap_mb));
    return {
      estimatedMb: headroom,
      method: "JS heap headroom (performance.memory) · not OS free RAM",
    };
  }
  if (device.device_memory_gb != null && device.device_memory_gb > 0) {
    // Browsers rarely expose the full device RAM to one tab; use a conservative share.
    const mb = Math.round(device.device_memory_gb * 1024 * 0.125);
    return {
      estimatedMb: mb,
      method: "≈12.5% of navigator.deviceMemory as a conservative browser share · not free RAM",
    };
  }
  return {
    estimatedMb: null,
    method: "Not exposed by this browser",
  };
}

export function memoryCompatibility(task: TaskMemoryEstimate, budget: TaskBudget): MemoryCompatibility {
  if (task.estimatedMb == null || budget.estimatedMb == null) return "unknown";
  if (budget.estimatedMb < task.estimatedMb * 0.5) return "insufficient";
  if (budget.estimatedMb < task.estimatedMb * 1.25) return "caution";
  return "suitable";
}

export function buildMemoryPreflight(device: DeviceInfo, offer: Offer | null | undefined): MemoryPreflight {
  const task = estimateTaskMemoryMb(offer);
  const budget = estimateTaskBudgetMb(device);
  const compatibility = memoryCompatibility(task, budget);
  let warning: string | null = null;
  if (compatibility === "insufficient") {
    warning = "Estimated task memory may exceed the estimated browser budget. You can still proceed — the coordinator decides assignment.";
  } else if (compatibility === "caution") {
    warning = "Limited headroom versus the estimated task requirement. Proceed with caution.";
  } else if (compatibility === "unknown") {
    warning = "Compatibility is unknown because the browser or workload lacks a reliable memory figure.";
  }
  return {
    deviceMemoryGb: device.device_memory_gb,
    jsHeapUsedMb: device.js_heap_mb,
    jsHeapLimitMb: device.js_heap_limit_mb,
    memorySource: device.memory_source,
    task,
    budget,
    compatibility,
    warning,
  };
}

export function formatMb(mb: number | null): string {
  if (mb == null) return "Not exposed by this browser";
  if (mb >= 1024) return `${(mb / 1024).toFixed(mb >= 10240 ? 0 : 1)} GB`;
  return `${mb} MB`;
}

export function compatibilityLabel(value: MemoryCompatibility): string {
  switch (value) {
    case "suitable":
      return "Suitable";
    case "caution":
      return "Caution";
    case "insufficient":
      return "Insufficient (estimate)";
    case "unknown":
      return "Unknown";
    default: {
      const unexpected: never = value;
      return unexpected;
    }
  }
}
