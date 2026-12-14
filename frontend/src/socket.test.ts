import { afterEach, describe, expect, it, vi } from "vitest";
import { openSocket } from "./socket";

class FakeSocket {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  sent: string[] = [];

  constructor(public url: string) {}

  send(data: string) {
    this.sent.push(data);
  }

  close() {}
}

describe("worker socket", () => {
  const sockets: FakeSocket[] = [];

  afterEach(() => {
    sockets.length = 0;
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("reconnects after a drop and stops on an unauthorized close", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "WebSocket",
      class extends FakeSocket {
        constructor(url: string) {
          super(url);
          sockets.push(this);
        }
      },
    );
    const states: string[] = [];
    const stop = openSocket(
      "session",
      { role: "worker", worker_id: "worker-1", worker_token: "secret" },
      () => undefined,
      (state) => states.push(state),
    );
    sockets[0].onopen?.();
    expect(sockets[0].sent[0]).toContain("worker-1");
    sockets[0].onmessage?.({ data: JSON.stringify({ type: "ready" }) });
    expect(states).toContain("open");
    sockets[0].onclose?.({ code: 1006 });
    expect(states.at(-1)).toBe("closed");
    await vi.advanceTimersByTimeAsync(500);
    expect(sockets).toHaveLength(2);
    sockets[1].onclose?.({ code: 4401 });
    expect(states.at(-1)).toBe("unauthorized");
    await vi.advanceTimersByTimeAsync(8000);
    expect(sockets).toHaveLength(2);
    stop();
  });
});
