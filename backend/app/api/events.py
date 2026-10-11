"""Canal SSE: el navegador abre UNA conexión y recibe avisos de cambios."""

import asyncio
import json

from fastapi import APIRouter, Request, Response
from fastapi.responses import StreamingResponse

from app.config import get_settings
from app.event_bus import bus

router = APIRouter(tags=["events"])

KEEPALIVE_SECONDS = 15


@router.get("/api/events")
async def server_events(request: Request):
    if get_settings().serverless:
        # Sin proceso persistente no hay canal en vivo. Un 204 le dice al
        # navegador que no reintente; el frontend pasa a refrescar por intervalos.
        return Response(status_code=204)
    queue = bus.subscribe()

    async def stream():
        try:
            yield "retry: 3000\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    message = await asyncio.wait_for(queue.get(), timeout=KEEPALIVE_SECONDS)
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
                    continue
                yield f"data: {json.dumps(message, default=str)}\n\n"
        finally:
            bus.unsubscribe(queue)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
