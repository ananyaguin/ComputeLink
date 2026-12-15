export type DeviceInfo = {
  hardware_concurrency: number | null;
  device_memory_gb: number | null;
  user_agent: string;
  browser: string;
  device_type: "desktop" | "mobile" | "tablet";
  gpu_available: boolean;
  gpu_adapter: string | null;
  js_heap_mb: number | null;
  js_heap_limit_mb: number | null;
  memory_source: "deviceMemory" | "performance.memory" | "deviceMemory+performance.memory" | "unavailable";
  logical_processors_note: string;
};

type PerfMemory = { usedJSHeapSize?: number; jsHeapSizeLimit?: number; totalJSHeapSize?: number };

export function readDevice(): DeviceInfo {
  const ua = navigator.userAgent.slice(0, 300);
  const nav = navigator as Navigator & { deviceMemory?: number };
  let device_type: DeviceInfo["device_type"] = "desktop";
  if (/iPad|Tablet/i.test(ua)) device_type = "tablet";
  else if (/Mobi|Android|iPhone/i.test(ua)) device_type = "mobile";

  let browser = "Browser";
  if (ua.includes("Edg/")) browser = "Edge";
  else if (ua.includes("Chrome/") || ua.includes("CriOS/")) browser = "Chrome";
  else if (ua.includes("Firefox/") || ua.includes("FxiOS/")) browser = "Firefox";
  else if (ua.includes("Safari/")) browser = "Safari";

  const cores = navigator.hardwareConcurrency;
  const deviceMemory = typeof nav.deviceMemory === "number" && nav.deviceMemory > 0 ? nav.deviceMemory : null;
  const heap = readJsHeap();
  let memory_source: DeviceInfo["memory_source"] = "unavailable";
  if (deviceMemory != null && heap.usedMb != null) memory_source = "deviceMemory+performance.memory";
  else if (deviceMemory != null) memory_source = "deviceMemory";
  else if (heap.usedMb != null) memory_source = "performance.memory";

  return {
    hardware_concurrency: typeof cores === "number" && cores > 0 ? cores : null,
    device_memory_gb: deviceMemory,
    user_agent: ua,
    browser,
    device_type,
    gpu_available: "gpu" in navigator,
    gpu_adapter: null,
    js_heap_mb: heap.usedMb,
    js_heap_limit_mb: heap.limitMb,
    memory_source,
    logical_processors_note:
      "navigator.hardwareConcurrency reports logical processors, not guaranteed physical cores.",
  };
}

function readJsHeap(): { usedMb: number | null; limitMb: number | null } {
  const memory = (performance as Performance & { memory?: PerfMemory }).memory;
  if (!memory) return { usedMb: null, limitMb: null };
  const used =
    typeof memory.usedJSHeapSize === "number" ? Math.round((memory.usedJSHeapSize / (1024 * 1024)) * 10) / 10 : null;
  const limit =
    typeof memory.jsHeapSizeLimit === "number"
      ? Math.round((memory.jsHeapSizeLimit / (1024 * 1024)) * 10) / 10
      : null;
  return { usedMb: used, limitMb: limit };
}

/** Probe WebGPU adapter. Availability alone is not proof of GPU utilization. */
export async function probeGpu(): Promise<{ available: boolean; adapter: string | null }> {
  const gpu = (navigator as Navigator & {
    gpu?: {
      requestAdapter: () => Promise<{
        requestAdapterInfo?: () => Promise<{ vendor?: string; architecture?: string; device?: string }>;
      } | null>;
    };
  }).gpu;
  if (!gpu) return { available: false, adapter: null };
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) return { available: false, adapter: null };
    let label = "adapter";
    try {
      const info = adapter.requestAdapterInfo ? await adapter.requestAdapterInfo() : null;
      if (info) {
        label = [info.vendor, info.architecture, info.device].filter(Boolean).join(" ").slice(0, 120) || "adapter";
      }
    } catch {
      label = "adapter";
    }
    return { available: true, adapter: label };
  } catch {
    return { available: false, adapter: null };
  }
}

export async function assessDevice(): Promise<DeviceInfo> {
  const base = readDevice();
  const gpu = await probeGpu();
  return {
    ...base,
    gpu_available: gpu.available,
    gpu_adapter: gpu.adapter,
  };
}
