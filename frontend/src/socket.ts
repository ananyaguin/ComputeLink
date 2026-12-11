import { backendWs } from "./origin";

export type SocketState = "connecting" | "open" | "closed" | "unauthorized";

export function openSocket(
  sessionId: string,
  auth: Record<string, string>,
  onEvent: (message: { type: string; scope?: string }) => void,
  onState: (state: SocketState) => void,
): () => void {
  let stopped = false;
  let socket: WebSocket | null = null;
  let attempt = 0;
  let timer = 0;

  const connect = () => {
    if (stopped) return;
    onState("connecting");
    socket = new WebSocket(backendWs(sessionId));
    socket.onopen = () => {
      socket?.send(JSON.stringify(auth));
    };
    socket.onmessage = (event) => {
      let message: { type: string; scope?: string };
      try {
        message = JSON.parse(String(event.data)) as { type: string; scope?: string };
      } catch {
        return;
      }
      if (message.type === "ready") {
        attempt = 0;
        onState("open");
        return;
      }
      onEvent(message);
    };
    socket.onclose = (event) => {
      if (stopped) return;
      if (event.code === 4401) {
        onState("unauthorized");
        return;
      }
      onState("closed");
      const wait = Math.min(8000, 500 * 2 ** attempt);
      attempt += 1;
      timer = window.setTimeout(connect, wait);
    };
  };

  connect();
  const ping = window.setInterval(() => {
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: "ping" }));
    }
  }, 20_000);

  return () => {
    stopped = true;
    window.clearTimeout(timer);
    window.clearInterval(ping);
    socket?.close();
  };
}
