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
from app.agent.tools import TOOL_LABELS, TOOL_SCHEMAS, ToolExecutor

log = logging.getLogger(__name__)

MAX_STEPS = 6
MAX_HISTORY = 20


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

    for _ in range(MAX_STEPS):
        try:
            reply = await llm.complete(messages, TOOL_SCHEMAS)
        except LLMError as exc:
            yield {"type": "error", "message": str(exc)}
            return

        tool_calls = reply.get("tool_calls") or []
        if not tool_calls:
            yield {"type": "message", "content": (reply.get("content") or "").strip()}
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
