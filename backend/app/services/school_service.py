"""Sección Escolar: asignaturas, exámenes y cálculo de la nota final."""

import math

from sqlalchemy import delete
from sqlmodel import Session, col, func, select

from app.event_bus import bus
from app.models import Exam, Subject

MODES = ("average", "weighted")


class SchoolNotFound(Exception):
    pass


def _notify() -> None:
    bus.publish("school.changed")


def _subject(session: Session, subject_id: int) -> Subject:
    subject = session.get(Subject, subject_id)
    if subject is None:
        raise SchoolNotFound(f"No existe la asignatura {subject_id}")
    return subject


def _exam(session: Session, exam_id: int) -> Exam:
    exam = session.get(Exam, exam_id)
    if exam is None:
        raise SchoolNotFound(f"No existe el examen {exam_id}")
    return exam


def _next_position(session: Session, column, *where) -> float:
    """Lo nuevo va al final de su lista."""
    last = session.exec(select(func.max(column)).where(*where)).one()
    return (last + 1.0) if last is not None else 0.0


# ── Cálculo ─────────────────────────────────────────────────────────
def final_grade(mode: str, exams: list[Exam]) -> float | None:
    """Nota final con los exámenes que YA tienen nota (None si no hay ninguno).

    - average: media aritmética.
    - weighted: media ponderada por `weight`. Se divide entre el peso de lo
      ya calificado, así que a mitad de curso da "cómo vas hasta ahora" y,
      con todo puesto y los pesos sumando 100, la nota final exacta.
    """
    graded = [e for e in exams if e.grade is not None]
    if mode == "weighted":
        weighted = [e for e in graded if e.weight]
        total = sum(e.weight for e in weighted)
        if not total:
            return None
        return round(sum(e.grade * e.weight for e in weighted) / total, 2)
    if not graded:
        return None
    return round(sum(e.grade for e in graded) / len(graded), 2)


PASS = 5.0


def needed_to_pass(mode: str, exams: list[Exam]) -> dict | None:
    """Nota que hace falta en el ÚNICO examen sin nota para que la final dé
    un 5. Solo si todos los demás ya están calificados (y, en ponderada, si
    ese examen tiene peso). ``grade`` va redondeada hacia arriba (sacar eso
    basta); 0 = aprobado aunque saque un 0; más de 10 = no llega ni con un 10.
    """
    pending = [e for e in exams if e.grade is None]
    graded = [e for e in exams if e.grade is not None]
    if len(pending) != 1 or not graded:
        return None
    missing = pending[0]
    if mode == "weighted":
        if not missing.weight:
            return None
        weighted = [e for e in graded if e.weight]
        total = sum(e.weight for e in weighted) + missing.weight
        needed = (PASS * total - sum(e.grade * e.weight for e in weighted)) / missing.weight
    else:
        needed = PASS * (len(graded) + 1) - sum(e.grade for e in graded)
    # El margen evita que 6,5 se convierta en 6,51 por los decimales de coma flotante.
    grade = max(0.0, math.ceil(round(needed * 100, 6)) / 100)
    return {"exam_id": missing.id, "grade": grade}


def subject_out(subject: Subject, exams: list[Exam]) -> dict:
    return {
        "id": subject.id,
        "name": subject.name,
        "mode": subject.mode,
        "exams": [
            {"id": e.id, "name": e.name, "grade": e.grade, "weight": e.weight} for e in exams
        ],
        "final_grade": final_grade(subject.mode, exams),
        "needed_to_pass": needed_to_pass(subject.mode, exams),
        # Suma de todos los pesos: la interfaz avisa si no llega a 100.
        "weight_total": round(sum(e.weight or 0 for e in exams), 2),
    }


# ── Lectura ─────────────────────────────────────────────────────────
def _exams_of(session: Session, subject_id: int) -> list[Exam]:
    return list(
        session.exec(
            select(Exam).where(Exam.subject_id == subject_id).order_by(col(Exam.position), col(Exam.id))
        )
    )


def get_subject(session: Session, subject_id: int) -> dict:
    return subject_out(_subject(session, subject_id), _exams_of(session, subject_id))


def list_subjects(session: Session) -> list[dict]:
    subjects = session.exec(select(Subject).order_by(col(Subject.position), col(Subject.id))).all()
    exams = session.exec(select(Exam).order_by(col(Exam.position), col(Exam.id))).all()
    by_subject: dict[int, list[Exam]] = {}
    for exam in exams:
        by_subject.setdefault(exam.subject_id, []).append(exam)
    return [subject_out(s, by_subject.get(s.id, [])) for s in subjects]


# ── Asignaturas ─────────────────────────────────────────────────────
def create_subject(session: Session, name: str) -> dict:
    subject = Subject(name=name.strip(), position=_next_position(session, Subject.position))
    session.add(subject)
    session.commit()
    session.refresh(subject)
    _notify()
    return subject_out(subject, [])


def update_subject(session: Session, subject_id: int, name: str | None = None, mode: str | None = None) -> dict:
    subject = _subject(session, subject_id)
    if name is not None:
        subject.name = name.strip()
    if mode is not None:
        subject.mode = mode
    session.add(subject)
    session.commit()
    _notify()
    return get_subject(session, subject_id)


def delete_subject(session: Session, subject_id: int) -> None:
    subject = _subject(session, subject_id)
    session.execute(delete(Exam).where(col(Exam.subject_id) == subject_id))
    session.delete(subject)
    session.commit()
    _notify()


# ── Exámenes ────────────────────────────────────────────────────────
def add_exam(
    session: Session,
    subject_id: int,
    name: str = "",
    grade: float | None = None,
    weight: float | None = None,
) -> dict:
    _subject(session, subject_id)
    position = _next_position(session, Exam.position, Exam.subject_id == subject_id)
    session.add(Exam(subject_id=subject_id, name=name.strip(), grade=grade, weight=weight, position=position))
    session.commit()
    _notify()
    return get_subject(session, subject_id)


def update_exam(session: Session, exam_id: int, **changes) -> dict:
    """`changes` solo trae lo que se quiere tocar; en nota y peso, None = borrar el valor."""
    exam = _exam(session, exam_id)
    for key, value in changes.items():
        setattr(exam, key, value.strip() if isinstance(value, str) else value)
    session.add(exam)
    session.commit()
    _notify()
    return get_subject(session, exam.subject_id)


def delete_exam(session: Session, exam_id: int) -> dict:
    exam = _exam(session, exam_id)
    subject_id = exam.subject_id
    session.delete(exam)
    session.commit()
    _notify()
    return get_subject(session, subject_id)
