/** Backend calls use this origin. The page origin is only the worker UI. */
export function backendOrigin(): string {
  const configured = import.meta.env.VITE_BACKEND_PORT;
  const port = typeof configured === "string" && configured.length > 0 ? configured : "8000";
  const host = window.location.hostname;
  const name = host === "localhost" || host === "127.0.0.1" || host === "::1" ? "127.0.0.1" : host;
  const proto = window.location.protocol === "https:" ? "https:" : "http:";
  return `${proto}//${name}:${port}`;
}

export function aiOrigin(): string {
  const configured = import.meta.env.VITE_AI_PORT;
  const port = typeof configured === "string" && configured.length > 0 ? configured : "8001";
  const http = backendOrigin();
  return http.replace(/:\d+$/, `:${port}`);
}

export function backendWs(sessionId: string): string {
  const http = backendOrigin();
  const proto = http.startsWith("https:") ? "wss:" : "ws:";
  return `${proto}//${http.replace(/^https?:\/\//, "")}/ws/${sessionId}`;
}

/** Join links use the LAN address and the port this page is actually served on. */
export function shareJoinUrl(serverUrl: string, lanIp: string): string {
  if (!serverUrl || !lanIp) return serverUrl;
  try {
    const parsed = new URL(serverUrl);
    parsed.protocol = window.location.protocol;
    parsed.hostname = lanIp;
    parsed.port = window.location.port;
    return parsed.toString();
  } catch {
    return serverUrl;
  }
}
