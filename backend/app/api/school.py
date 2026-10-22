from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlmodel import Session

from app.db import get_session
from app.services import school_service
from app.services.school_service import SchoolNotFound

router = APIRouter(prefix="/api/school", tags=["school"])

Grade = Field(default=None, ge=0, le=10)  # sobre 10
Weight = Field(default=None, ge=0, le=100)  # % de la nota final


class ExamOut(BaseModel):
    id: int
    name: str
    grade: float | None
    weight: float | None


class NeededOut(BaseModel):
    exam_id: int
    grade: float


class SubjectOut(BaseModel):
    id: int
    name: str
    mode: Literal["average", "weighted"]
    exams: list[ExamOut]
    final_grade: float | None
    # Lo que hay que sacar en el único examen sin nota para aprobar (o None).
    needed_to_pass: NeededOut | None
    weight_total: float


class SubjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class SubjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    mode: Literal["average", "weighted"] | None = None


class ExamCreate(BaseModel):
    name: str = Field(default="", max_length=120)
    grade: float | None = Grade
    weight: float | None = Weight


class ExamUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=120)
    grade: float | None = Grade
    weight: float | None = Weight


def _404(exc: SchoolNotFound) -> HTTPException:
    return HTTPException(status_code=404, detail=str(exc))


@router.get("/subjects", response_model=list[SubjectOut])
def list_subjects(session: Session = Depends(get_session)):
    return school_service.list_subjects(session)


@router.post("/subjects", response_model=SubjectOut, status_code=201)
def create_subject(body: SubjectCreate, session: Session = Depends(get_session)):
    return school_service.create_subject(session, body.name)


@router.patch("/subjects/{subject_id}", response_model=SubjectOut)
def update_subject(subject_id: int, body: SubjectUpdate, session: Session = Depends(get_session)):
    try:
        return school_service.update_subject(session, subject_id, body.name, body.mode)
    except SchoolNotFound as exc:
        raise _404(exc) from exc


@router.delete("/subjects/{subject_id}", status_code=204)
def delete_subject(subject_id: int, session: Session = Depends(get_session)):
    try:
        school_service.delete_subject(session, subject_id)
    except SchoolNotFound as exc:
        raise _404(exc) from exc
    return Response(status_code=204)


# Las rutas de exámenes devuelven la asignatura entera, ya con la nota final
# recalculada: la interfaz no tiene que repetir la cuenta.
@router.post("/subjects/{subject_id}/exams", response_model=SubjectOut, status_code=201)
def add_exam(subject_id: int, body: ExamCreate, session: Session = Depends(get_session)):
    try:
        return school_service.add_exam(session, subject_id, body.name, body.grade, body.weight)
    except SchoolNotFound as exc:
        raise _404(exc) from exc


@router.patch("/exams/{exam_id}", response_model=SubjectOut)
def update_exam(exam_id: int, body: ExamUpdate, session: Session = Depends(get_session)):
    changes = body.model_dump(exclude_unset=True)
    if changes.get("name", "") is None:
        changes.pop("name")
    try:
        return school_service.update_exam(session, exam_id, **changes)
    except SchoolNotFound as exc:
        raise _404(exc) from exc


@router.delete("/exams/{exam_id}", response_model=SubjectOut)
def delete_exam(exam_id: int, session: Session = Depends(get_session)):
    try:
        return school_service.delete_exam(session, exam_id)
    except SchoolNotFound as exc:
        raise _404(exc) from exc
