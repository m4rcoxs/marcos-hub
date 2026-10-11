"""Prueba rápida de la conexión con iCloud Calendar.

Uso (desde backend/, con el .env relleno):
    python -m scripts.probe_icloud
"""

from datetime import timedelta

from app.config import get_settings
from app.integrations.calendar.icloud import ICloudProvider
from app.timeutil import now_local


def main() -> None:
    settings = get_settings()
    if not settings.icloud_enabled:
        raise SystemExit("Faltan ICLOUD_USER / ICLOUD_APP_PASSWORD en backend/.env")

    provider = ICloudProvider(settings)
    print("Calendarios:", ", ".join(provider.calendar_names()))

    start = now_local().replace(hour=0, minute=0, second=0, microsecond=0)
    events = sorted(provider.fetch(start, start + timedelta(days=7)), key=lambda e: e.start)
    print(f"\n{len(events)} eventos en los próximos 7 días:")
    for ev in events:
        when = ev.start.strftime("%a %d/%m") + ("  todo el día" if ev.all_day else ev.start.strftime(" %H:%M"))
        print(f"  {when}  {ev.title}  [{ev.calendar}]")


if __name__ == "__main__":
    main()
