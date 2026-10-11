"""Pub/sub en memoria para notificar cambios al frontend vía SSE.

Cualquier parte del backend (endpoint REST, agente IA, sincronizador de
iCloud) llama a ``bus.publish("tasks.changed")`` y todos los navegadores
abiertos reciben el aviso e invalidan su caché de TanStack Query.

Es seguro llamar a ``publish`` desde hilos (los endpoints síncronos de
FastAPI se ejecutan en un threadpool).
"""

import asyncio
import logging
from typing import Any

log = logging.getLogger(__name__)


class EventBus:
    def __init__(self) -> None:
        self._subscribers: set[asyncio.Queue] = set()
        self._loop: asyncio.AbstractEventLoop | None = None

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def subscribe(self) -> asyncio.Queue:
        queue: asyncio.Queue = asyncio.Queue(maxsize=100)
        self._subscribers.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue) -> None:
        self._subscribers.discard(queue)

    def publish(self, event_type: str, data: Any = None) -> None:
        message = {"type": event_type, "data": data}
        loop = self._loop
        if loop is None or loop.is_closed():
            return
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        if running is loop:
            self._dispatch(message)
        else:
            loop.call_soon_threadsafe(self._dispatch, message)

    def _dispatch(self, message: dict) -> None:
        for queue in list(self._subscribers):
            try:
                queue.put_nowait(message)
            except asyncio.QueueFull:
                log.warning("Cliente SSE lento: se descarta un evento")


bus = EventBus()
