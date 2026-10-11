"""Comprueba la base de datos configurada en DATABASE_URL.

    python -m scripts.check_db          # solo mira: conexión y tablas existentes
    python -m scripts.check_db --init   # crea las tablas del HUB y prueba leer/escribir
"""

import sys

from sqlalchemy import inspect, text


def main() -> int:
    from app.db import engine, init_db

    with engine.connect() as conn:
        version = conn.execute(text("select version()")).scalar_one()
    print("Conexión OK:", version.split(",")[0])

    from sqlmodel import SQLModel

    from app import models  # noqa: F401

    existing = set(inspect(engine).get_table_names())
    ours = {table.name for table in SQLModel.metadata.sorted_tables}
    print("Tablas ya existentes:", sorted(existing) or "(ninguna)")
    print("Tablas del HUB:", sorted(ours))
    print("De esas, ya creadas:", sorted(existing & ours) or "(ninguna)")

    if "--init" not in sys.argv:
        return 0

    init_db()
    from app.kv import kv_get, kv_set
    from app.models import KeyValue
    from sqlmodel import Session

    kv_set("_check", "ok")
    assert kv_get("_check") == "ok"
    with Session(engine) as session:
        session.delete(session.get(KeyValue, "_check"))
        session.commit()
    print("Tablas creadas y lectura/escritura OK.")

    if engine.dialect.name == "postgresql":
        with engine.connect() as conn:
            rows = conn.execute(
                text("select relname, relrowsecurity from pg_class where relname = any(:names)"),
                {"names": sorted(ours)},
            ).all()
        print("RLS activado:", {name: enabled for name, enabled in rows})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
