"""Conecta (o desconecta) el bot de Telegram con la app publicada.

    python -m scripts.telegram_webhook set https://tu-app.vercel.app
    python -m scripts.telegram_webhook info
    python -m scripts.telegram_webhook delete   # vuelve al modo local (polling)

Lee TELEGRAM_BOT_TOKEN y TELEGRAM_WEBHOOK_SECRET de backend/.env; el
secreto tiene que ser el mismo que el configurado en Vercel.
"""

import sys

import httpx

from app.config import get_settings


def main() -> int:
    settings = get_settings()
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    if not settings.telegram_bot_token:
        print("Falta TELEGRAM_BOT_TOKEN en backend/.env")
        return 1
    api = f"https://api.telegram.org/bot{settings.telegram_bot_token}"

    if action == "set" and len(sys.argv) == 3:
        if not settings.telegram_webhook_secret:
            print("Falta TELEGRAM_WEBHOOK_SECRET en backend/.env")
            return 1
        url = sys.argv[2].rstrip("/") + "/api/telegram/webhook"
        response = httpx.post(
            f"{api}/setWebhook",
            json={
                "url": url,
                "secret_token": settings.telegram_webhook_secret,
                "allowed_updates": ["message", "callback_query"],
                "drop_pending_updates": True,
            },
        )
        print(f"Webhook → {url}")
    elif action == "delete":
        response = httpx.post(f"{api}/deleteWebhook")
    elif action == "info":
        response = httpx.get(f"{api}/getWebhookInfo")
    else:
        print(__doc__)
        return 1

    print(response.json())
    return 0 if response.json().get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
