from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel
from sqlmodel import Session

from app.db import get_session
from app.runtime import get_llm
from app.schemas import TaskCreate, TaskMove, TaskOut, Title, TaskUpdate
from app.services import quick_task, task_service
from app.timeutil import now_local
from app.services.task_service import TaskNotFound, TaskRuleError

router = APIRouter(prefix="/api/tasks", tags=["tasks"])


def _404(exc: TaskNotFound) -> HTTPException:
    return HTTPException(status_code=404, detail=str(exc))


@router.get("", response_model=list[TaskOut])
def list_tasks(archived: bool = False, session: Session = Depends(get_session)):
    if archived:
        return task_service.list_tasks(session, archived=True)
    # Las pendientes con sus subtareas, también las ya hechas (para "1 de 2").
    tasks = task_service.list_tasks(session, subtasks=True)
    open_ids = {t.id for t in tasks if t.parent_id is None}
    return tasks + task_service.done_subtasks(session, open_ids)


@router.post("", response_model=TaskOut, status_code=201)
def create_task(body: TaskCreate, session: Session = Depends(get_session)):
    try:
        return task_service.create_task(
            session, body.title, body.notes, body.due_date, body.planned_date, body.color, body.parent_id
        )
    except TaskNotFound as exc:
        raise _404(exc) from exc
    except TaskRuleError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


class QuickTask(BaseModel):
    text: Title


@router.post("/quick", response_model=TaskOut, status_code=201)
async def quick_add(body: QuickTask, session: Session = Depends(get_session)):
    """«Añadir tarea» con la fecha escrita como se habla: la IA saca el
    título, y si es entrega o algo para un día (`quick_task.py`)."""
    parsed = await quick_task.understand(get_llm(), body.text, now_local().date())
    return task_service.create_task(session, **parsed)


@router.patch("/{task_id}", response_model=TaskOut)
def update_task(task_id: int, body: TaskUpdate, session: Session = Depends(get_session)):
    try:
        return task_service.update_task(session, task_id, **body.model_dump(exclude_unset=True))
    except TaskNotFound as exc:
        raise _404(exc) from exc
    except TaskRuleError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{task_id}/move", response_model=TaskOut)
def move_task(task_id: int, body: TaskMove, session: Session = Depends(get_session)):
    try:
        return task_service.move_task(session, task_id, body.prev_id, body.next_id)
    except TaskNotFound as exc:
        raise _404(exc) from exc


@router.delete("/{task_id}", status_code=204)
def delete_task(task_id: int, session: Session = Depends(get_session)):
    try:
        task_service.delete_task(session, task_id)
    except TaskNotFound as exc:
        raise _404(exc) from exc
    return Response(status_code=204)
