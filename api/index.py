"""Punto de entrada en Vercel: todo /api/* se sirve con la app FastAPI de
backend/. En local no se usa (ahí se arranca uvicorn desde backend/)."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from app.main import app  # noqa: E402,F401
