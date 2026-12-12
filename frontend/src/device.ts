export type DeviceInfo = {
  hardware_concurrency: number | null;
  device_memory_gb: number | null;
  user_agent: string;
  browser: string;
  device_type: "desktop" | "mobile" | "tablet";
  gpu_available: boolean;
};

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
  return {
    hardware_concurrency: typeof cores === "number" && cores > 0 ? cores : null,
    device_memory_gb: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    user_agent: ua,
    browser,
    device_type,
    gpu_available: "gpu" in navigator,
  };
}
