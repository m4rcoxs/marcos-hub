"""Lo corregido en la revisión de octubre de 2026."""

import asyncio

import pytest

from app import auth
from app.agent import llm as llm_module
from app.agent.llm import FallbackLLM, LLMError
from tests.test_llm import Provider
from tests.test_serverless import settings  # noqa: F401  (fixture)


def test_login_stops_blind_guessing(client, settings, monkeypatch):  # noqa: F811
    async def no_wait(_seconds):
        return None

    monkeypatch.setattr(auth.asyncio, "sleep", no_wait)
    settings(app_password="secreta")
    ip = {"x-forwarded-for": "203.0.113.7"}
    auth.kv_set(auth.tries_key("203.0.113.7"), "0")

    for _ in range(auth.MAX_FAILS):
        assert client.post("/api/auth/login", json={"password": "mala"}, headers=ip).status_code == 401
    # Pasado el límite ni la buena entra desde esa conexión…
    assert client.post("/api/auth/login", json={"password": "secreta"}, headers=ip).status_code == 429
    # …pero sí desde otra.
    other = {"x-forwarded-for": "198.51.100.2"}
    assert client.post("/api/auth/login", json={"password": "secreta"}, headers=other).status_code == 200


def test_parallel_guesses_all_count():
    """Revisión de diciembre de 2026: 51 contraseñas a la vez dejaban el
    contador en 2. Ahora cada suma es un solo paso en la base de datos."""
    from concurrent.futures import ThreadPoolExecutor

    from app.kv import kv_incr, kv_set

    kv_set("test.parallel", "0")
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(lambda _: kv_incr("test.parallel"), range(40)))
    assert kv_incr("test.parallel") == 41


def test_kv_set_twice_at_once_on_a_new_key():
    """Dos peticiones que creaban la misma clave nueva a la vez: una fallaba."""
    from concurrent.futures import ThreadPoolExecutor

    from app.kv import kv_get, kv_set

    with ThreadPoolExecutor(8) as pool:
        list(pool.map(lambda i: kv_set("test.new-key", str(i)), range(16)))
    assert kv_get("test.new-key") in {str(i) for i in range(16)}


def test_blank_names_are_rejected(client):
    for path, field in [
        ("/api/tasks", "title"),
        ("/api/subscriptions", "name"),
        ("/api/habits", "name"),
        ("/api/projects", "name"),
        ("/api/school/subjects", "name"),
    ]:
        assert client.post(path, json={field: "   "}).status_code == 422, path
    # Los espacios de los lados se quitan.
    assert client.post("/api/projects", json={"name": "  Web  "}).json()["name"] == "Web"


def test_removing_the_due_date_lets_you_plan_later(client):
    task = client.post("/api/tasks", json={"title": "Informe", "due_date": "2026-10-25"}).json()
    r = client.patch(f"/api/tasks/{task['id']}", json={"due_date": None, "planned_date": "2026-11-30"})
    assert r.status_code == 200 and r.json()["planned_date"] == "2026-11-30" and r.json()["due_date"] is None
    client.delete(f"/api/tasks/{task['id']}")


def test_chat_only_takes_user_and_assistant_turns(client):
    assert client.post("/api/chat", json={"messages": [{"role": "system", "content": "x"}]}).status_code == 422
    assert client.post("/api/chat", json={"messages": [{"role": "user", "content": "x" * 9000}]}).status_code == 422


def test_fallback_gives_up_when_there_is_no_time_left(monkeypatch):
    clock = iter([0.0, 40.0])
    monkeypatch.setattr(llm_module, "_now", lambda: next(clock))
    groq, gemini = Provider("groq", fails=True), Provider("gemini", fails=False)
    # Groq ha tardado 40 s en fallar: Gemini no llegaría antes del corte de Vercel.
    with pytest.raises(LLMError):
        asyncio.run(FallbackLLM([groq, gemini]).complete([], []))
    assert gemini.calls == 0
