import asyncio
import threading
from collections import defaultdict

from fastapi import WebSocket


class Hub:
    def __init__(self) -> None:
        self._rooms: dict[str, set[WebSocket]] = defaultdict(set)
        self._async_lock = asyncio.Lock()
        self._workers: dict[str, int] = {}
        self._thread_lock = threading.Lock()

    async def register(self, session_id: str, ws: WebSocket) -> None:
        async with self._async_lock:
            self._rooms[session_id].add(ws)

    async def unregister(self, session_id: str, ws: WebSocket) -> None:
        async with self._async_lock:
            self._rooms[session_id].discard(ws)
            if not self._rooms[session_id]:
                self._rooms.pop(session_id, None)

    def worker_socket(self, worker_id: str, delta: int) -> None:
        with self._thread_lock:
            count = self._workers.get(worker_id, 0) + delta
            if count <= 0:
                self._workers.pop(worker_id, None)
            else:
                self._workers[worker_id] = count

    def worker_connected(self, worker_id: str) -> bool:
        with self._thread_lock:
            return self._workers.get(worker_id, 0) > 0

    async def broadcast(self, session_id: str, message: dict) -> None:
        async with self._async_lock:
            targets = list(self._rooms.get(session_id, ()))
        dead: list[WebSocket] = []
        for ws in targets:
            try:
                await ws.send_json(message)
            except Exception:
                dead.append(ws)
        if dead:
            async with self._async_lock:
                room = self._rooms.get(session_id)
                if room is None:
                    return
                for ws in dead:
                    room.discard(ws)


hub = Hub()
_loop: asyncio.AbstractEventLoop | None = None


def bind_loop(loop: asyncio.AbstractEventLoop) -> None:
    global _loop
    _loop = loop


def publish(session_id: str, scope: str = "all") -> None:
    if _loop is None:
        return
    message = {"type": "changed", "scope": scope}
    asyncio.run_coroutine_threadsafe(hub.broadcast(session_id, message), _loop)
