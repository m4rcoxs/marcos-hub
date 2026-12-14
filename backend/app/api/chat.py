import asyncio
import json

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlmodel import Session

from app.agent.checkin import write
from app.agent.prompts import build_system_prompt
from app.agent.runner import run_agent
from app.agent.tools import ToolExecutor
from app.db import engine
from app.runtime import get_llm
from app.schemas import ChatRequest
from app.services.calendar_service import CalendarService, get_calendar_service

router = APIRouter(tags=["chat"])


def _system_prompt(cal: CalendarService) -> str:
    with Session(engine) as session:
        return build_system_prompt(session, cal)


@router.post("/api/chat")
async def chat(
    body: ChatRequest,
    cal: CalendarService = Depends(get_calendar_service),
):
    """Responde en NDJSON (un objeto JSON por línea) para que la UI pueda
    mostrar en vivo qué herramientas va usando el agente."""
    llm = get_llm()

    async def stream():
        if llm is None:
            yield _line(
                {
                    "type": "error",
                    "message": "La IA no está configurada: falta LLM_API_KEY en la configuración del servidor.",
                }
            )
            return
        system_prompt = await asyncio.to_thread(_system_prompt, cal)
        history = [m.model_dump() for m in body.messages]
        async for event in run_agent(llm, ToolExecutor(cal), system_prompt, history):
            yield _line(event)

    return StreamingResponse(stream(), media_type="application/x-ndjson")


@router.post("/api/now")
async def what_now(cal: CalendarService = Depends(get_calendar_service)) -> dict:
    """«¿Qué hago ahora?» de Inicio: una o dos frases con lo que toca ya.
    Sin IA (o si falla), lo primero que vence."""
    return {"text": await write("now", get_llm(), cal, channel="web")}


def _line(obj: dict) -> str:
    return json.dumps(obj, ensure_ascii=False) + "\n"
