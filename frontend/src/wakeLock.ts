/** Screen Wake Lock when supported. No-op on unsupported browsers. */

type WakeHandle = { release: () => Promise<void> };

let handle: WakeHandle | null = null;

export async function requestWakeLock(): Promise<boolean> {
  const nav = navigator as Navigator & {
    wakeLock?: { request: (type: "screen") => Promise<WakeHandle> };
  };
  if (!nav.wakeLock) return false;
  try {
    handle = await nav.wakeLock.request("screen");
    return true;
  } catch {
    handle = null;
    return false;
  }
}

export async function releaseWakeLock(): Promise<void> {
  if (!handle) return;
  try {
    await handle.release();
  } catch {
    // Ignore release failures when the page is already suspended.
  }
  handle = null;
}
