import os
import tempfile

# BD temporal y sin iCloud ni IA real, ANTES de importar la app.
_tmp = tempfile.mkdtemp()
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"
os.environ["ICLOUD_USER"] = ""
os.environ["ICLOUD_APP_PASSWORD"] = ""
os.environ["LLM_API_KEY"] = ""
for _name in ("TELEGRAM_BOT_TOKEN", "TELEGRAM_WEBHOOK_SECRET", "CRON_SECRET", "APP_PASSWORD", "VERCEL"):
    os.environ[_name] = ""

# Los tests antiguos crean eventos; el modo solo lectura tiene los suyos.
os.environ["CALENDAR_READ_ONLY"] = "false"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture(autouse=True)
def no_real_news(monkeypatch):
    """Ningún test lee los periódicos de verdad: sin internet no hay noticias."""
    from app.services import news_service

    async def nothing():
        return []

    monkeypatch.setattr(news_service, "fetch_articles", nothing)


@pytest.fixture(autouse=True)
def no_real_aid_pages(monkeypatch):
    """Las ayudas tampoco van a internet (BOE, BOJA, páginas de la UMA)."""
    import httpx

    from app.services import aid_service

    def offline(url, json_api=False):
        raise httpx.ConnectError("sin internet en las pruebas")

    monkeypatch.setattr(aid_service, "http_get", offline)
