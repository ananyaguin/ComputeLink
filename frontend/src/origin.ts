/** Absolute public backend origin when the UI is not on the same host:port as Java. */
function configuredBackendOrigin(): string | null {
  const raw = import.meta.env.VITE_PUBLIC_BACKEND_URL;
  if (typeof raw !== "string" || raw.trim().length === 0) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Backend REST/WebSocket origin.
 * Priority: VITE_PUBLIC_BACKEND_URL → same-origin (empty port / reverse proxy) when
 * VITE_BACKEND_SAME_ORIGIN=1 → page host + VITE_BACKEND_PORT (default 8080).
 */
export function backendOrigin(): string {
  const absolute = configuredBackendOrigin();
  if (absolute) return absolute;

  const sameOrigin = import.meta.env.VITE_BACKEND_SAME_ORIGIN === "1" || import.meta.env.VITE_BACKEND_SAME_ORIGIN === "true";
  if (sameOrigin) {
    return window.location.origin;
  }

  const configured = import.meta.env.VITE_BACKEND_PORT;
  const port = typeof configured === "string" && configured.length > 0 ? configured : "8080";
  const host = window.location.hostname;
  const name = host === "localhost" || host === "127.0.0.1" || host === "::1" ? "127.0.0.1" : host;
  const proto = window.location.protocol === "https:" ? "https:" : "http:";
  return `${proto}//${name}:${port}`;
}

export function aiOrigin(): string {
  const configuredAi = import.meta.env.VITE_PUBLIC_AI_URL;
  if (typeof configuredAi === "string" && configuredAi.trim().length > 0) {
    try {
      return new URL(configuredAi.trim()).origin;
    } catch {
      /* fall through */
    }
  }
  const configured = import.meta.env.VITE_AI_PORT;
  const port = typeof configured === "string" && configured.length > 0 ? configured : "8001";
  const http = backendOrigin();
  if (!/:\d+$/.test(http.replace(/^https?:\/\//, "").split("/")[0] ?? "")) {
    // Same-origin backend — AI still needs an explicit port unless VITE_PUBLIC_AI_URL is set.
    const host = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1" ? "127.0.0.1" : window.location.hostname;
    const proto = window.location.protocol === "https:" ? "https:" : "http:";
    return `${proto}//${host}:${port}`;
  }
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

/**
 * Join links for sharing.
 * When VITE_PUBLIC_FRONTEND_URL is set, rewrite to that public origin (never localhost in prod).
 * Otherwise keep LAN-friendly rewriting for local development.
 */
export function shareJoinUrl(serverUrl: string, lanIp: string): string {
  if (!serverUrl) return serverUrl;
  try {
    const parsed = new URL(serverUrl);
    const publicFrontend = import.meta.env.VITE_PUBLIC_FRONTEND_URL;
    if (typeof publicFrontend === "string" && publicFrontend.trim().length > 0) {
      const pub = new URL(publicFrontend.trim());
      parsed.protocol = pub.protocol;
      parsed.hostname = pub.hostname;
      parsed.port = pub.port;
      return parsed.toString();
    }
    parsed.protocol = window.location.protocol === "https:" ? "https:" : "http:";
    parsed.hostname = linkHost(shareHost(window.location.hostname, lanIp));
    parsed.port = window.location.port;
    return parsed.toString();
  } catch {
    return serverUrl;
  }
}

/** Human-readable coordinator reachability hint for error UI. */
export function coordinatorHint(): string {
  return backendOrigin();
}
