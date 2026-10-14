"""Bucle del agente: LLM → herramientas → LLM … hasta una respuesta final.

Emite eventos que el endpoint /api/chat reenvía al navegador línea a línea:
  {"type": "tool", "name": ..., "label": ..., "ok": bool}
  {"type": "message", "content": ...}
  {"type": "error", "message": ...}
"""

import json
import logging
from collections.abc import AsyncIterator

from app.agent.llm import LLMClient, LLMError
from app.agent.tools import TOOL_DONE, TOOL_LABELS, ToolExecutor, available_tools

log = logging.getLogger(__name__)

MAX_STEPS = 6
# Mensajes recientes que se le mandan a la IA: con pocos basta para seguir la
# conversación y se gastan menos tokens (Groq limita los tokens por minuto).
MAX_HISTORY = 12

EMPTY_NUDGE = "Confirma en una frase lo que acabas de hacer."
EMPTY_ERROR = "La IA no ha devuelto ninguna respuesta. Prueba a decirlo de otra forma."


async def run_agent(
    llm: LLMClient,
    executor: ToolExecutor,
    system_prompt: str,
    history: list[dict],
) -> AsyncIterator[dict]:
    messages: list[dict] = [{"role": "system", "content": system_prompt}]
    messages += [
        {"role": m["role"], "content": m["content"]}
        for m in history[-MAX_HISTORY:]
        if m["role"] in ("user", "assistant") and m["content"]
    ]

    done: list[str] = []  # herramientas ejecutadas con éxito en este turno
    retried_empty = False

    for _ in range(MAX_STEPS):
        try:
            reply = await llm.complete(messages, available_tools())
        except LLMError as exc:
            yield {"type": "error", "message": str(exc)}
            return

        tool_calls = reply.get("tool_calls") or []
        if not tool_calls:
            content = (reply.get("content") or "").strip()
            if content:
                yield {"type": "message", "content": content}
                return
            # Algunos modelos devuelven a veces un mensaje vacío, sobre todo
            # justo después de usar una herramienta. Se pide una vez más.
            if not retried_empty:
                retried_empty = True
                log.warning("El modelo devolvió una respuesta vacía; se reintenta")
                if messages[-1]["role"] == "tool":
                    messages.append({"role": "user", "content": EMPTY_NUDGE})
                continue
            if done:
                # Lo pedido SÍ se hizo: que no parezca un fallo y se repita.
                yield {"type": "message", "content": "Hecho: " + ", ".join(done) + "."}
            else:
                yield {"type": "error", "message": EMPTY_ERROR}
            return

        # Normaliza ids (algunos proveedores no los envían siempre).
        for index, call in enumerate(tool_calls):
            call.setdefault("id", f"call_{index}")
            call.setdefault("type", "function")
        messages.append(
            {"role": "assistant", "content": reply.get("content"), "tool_calls": tool_calls}
        )

        for call in tool_calls:
            name = call["function"]["name"]
            try:
                args = json.loads(call["function"].get("arguments") or "{}")
            except json.JSONDecodeError:
                args = None
            if not isinstance(args, dict):
                result = {"ok": False, "error": "Los argumentos no son JSON válido"}
            else:
                result = await executor.execute(name, args)
            log.info("tool %s(%s) -> ok=%s", name, args, result.get("ok"))
            if result.get("ok") and name in TOOL_DONE:
                done.append(TOOL_DONE[name])
            yield {
                "type": "tool",
                "name": name,
                "label": TOOL_LABELS.get(name, name),
                "ok": bool(result.get("ok")),
            }
            messages.append(
                {
                    "role": "tool",
                    "tool_call_id": call["id"],
                    "content": json.dumps(result, ensure_ascii=False, default=str),
                }
            )

    yield {"type": "message", "content": "He dado demasiadas vueltas; ¿puedes concretar un poco más?"}
