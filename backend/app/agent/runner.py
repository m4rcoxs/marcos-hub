"""Bucle del agente: LLM → herramientas → LLM … hasta una respuesta final.

Emite eventos que el endpoint /api/chat reenvía al navegador línea a línea:
  {"type": "tool", "name": ..., "label": ..., "ok": bool}
  {"type": "message", "content": ...}
  {"type": "error", "message": ...}
"""

import json
import logging
import re
from collections.abc import AsyncIterator

from app.agent.llm import LLMClient, LLMError
from app.agent.tools import TOOL_DONE, TOOL_LABELS, ToolExecutor, available_tools

log = logging.getLogger(__name__)

MAX_STEPS = 6
# Mensajes recientes que se le mandan a la IA: con pocos basta para seguir la
# conversación y se gastan menos tokens (Groq limita los tokens por minuto).
MAX_HISTORY = 12

MONTHS = [
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
]
# Guiones normales o "no separables" (‑), que algunos modelos usan en las fechas.
_DASH = "[-‐‑–]"
_ISO_DATETIME = re.compile(
    r"\s*\(?\b\d{4}" + _DASH + r"\d{2}" + _DASH + r"\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?"
    r"(?:Z|[+−-]\d{2}:?\d{2})?\)?"
)
_ISO_DATE = re.compile(r"\b(\d{4})" + _DASH + r"(\d{2})" + _DASH + r"(\d{2})\b")
_MARKDOWN = re.compile(r"\*\*|__|^#+\s*", re.MULTILINE)


def tidy(text: str) -> str:
    """Red de seguridad por si el modelo se salta las normas de estilo: la
    web y Telegram muestran texto plano, así que fuera negritas y marcas de
    tiempo técnicas, y las fechas ISO pasan a "18 de octubre"."""
    text = _MARKDOWN.sub("", text)
    text = _ISO_DATETIME.sub("", text)

    def human(match: re.Match) -> str:
        month = int(match.group(2))
        if not 1 <= month <= 12:
            return match.group(0)
        return f"{int(match.group(3))} de {MONTHS[month - 1]}"

    return _ISO_DATE.sub(human, text).strip()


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
            content = tidy(reply.get("content") or "")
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
