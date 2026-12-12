/** Backend calls use this origin. The page origin is only the worker UI. */
export function backendOrigin(): string {
  const configured = import.meta.env.VITE_BACKEND_PORT;
  const port = typeof configured === "string" && configured.length > 0 ? configured : "8080";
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

function loopback(host: string): boolean {
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
}

/** Prefer the host a phone can open. A LAN page wins over a loopback address from the server. */
export function shareHost(pageHost: string, lanIp: string): string {
  if (!loopback(pageHost)) return pageHost;
  if (lanIp && !loopback(lanIp)) return lanIp;
  return pageHost || lanIp;
}

/** Private IPv4 addresses become a nip.io name so chat apps treat the link as a URL. */
export function linkHost(host: string): string {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return host;
  const parts = match.slice(1).map(Number);
  if (parts.some((part) => part > 255)) return host;
  const [first, second] = parts;
  const privateAddress =
    first === 10 || (first === 192 && second === 168) || (first === 172 && second >= 16 && second <= 31);
  return privateAddress ? `${host}.nip.io` : host;
}

/** Join links use a reachable host and the port this page is actually served on. */
export function shareJoinUrl(serverUrl: string, lanIp: string): string {
  if (!serverUrl) return serverUrl;
  try {
    const parsed = new URL(serverUrl);
    parsed.protocol = window.location.protocol === "https:" ? "https:" : "http:";
    parsed.hostname = linkHost(shareHost(window.location.hostname, lanIp));
    parsed.port = window.location.port;
    return parsed.toString();
  } catch {
    return serverUrl;
  }
}
