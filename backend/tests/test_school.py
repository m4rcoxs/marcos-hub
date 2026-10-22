"""Sección Escolar: asignaturas, exámenes y las dos formas de calcular la nota."""


def test_average_mode(client):
    subject = client.post("/api/school/subjects", json={"name": "Matemáticas"}).json()
    assert subject["mode"] == "average" and subject["final_grade"] is None

    sid = subject["id"]
    client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Parcial 1", "grade": 6})
    client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Parcial 2", "grade": 9})
    # Un examen sin nota todavía no cuenta en la media.
    subject = client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Final"}).json()

    assert [e["name"] for e in subject["exams"]] == ["Parcial 1", "Parcial 2", "Final"]
    assert subject["final_grade"] == 7.5


def test_weighted_mode(client):
    sid = client.post("/api/school/subjects", json={"name": "Física"}).json()["id"]
    client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Parcial", "grade": 4, "weight": 30})
    subject = client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Final", "grade": 8, "weight": 70}).json()

    # En modo media los pesos se ignoran…
    assert subject["final_grade"] == 6.0
    # …y en ponderada mandan: 4·0,3 + 8·0,7 = 6,8.
    subject = client.patch(f"/api/school/subjects/{sid}", json={"mode": "weighted"}).json()
    assert subject["final_grade"] == 6.8 and subject["weight_total"] == 100


def test_weighted_mid_course_and_missing_weights(client):
    sid = client.post("/api/school/subjects", json={"name": "Historia"}).json()["id"]
    client.patch(f"/api/school/subjects/{sid}", json={"mode": "weighted"})
    client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Trabajo", "grade": 9, "weight": 20})
    client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Parcial", "grade": 5, "weight": 30})
    subject = client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Final", "weight": 40}).json()

    # Con el final aún sin nota: (9·20 + 5·30) / 50 = 6,6 "hasta ahora".
    assert subject["final_grade"] == 6.6
    # Los pesos suman 90: la interfaz lo avisa.
    assert subject["weight_total"] == 90

    # Un examen con nota pero sin peso no entra en la ponderada.
    subject = client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Extra", "grade": 10}).json()
    assert subject["final_grade"] == 6.6


def test_needed_to_pass_with_one_exam_left(client):
    sid = client.post("/api/school/subjects", json={"name": "Economía"}).json()["id"]
    client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Parcial 1", "grade": 4})
    client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Parcial 2", "grade": 4.5})
    subject = client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Final"}).json()
    final_id = subject["exams"][2]["id"]

    # Media: 15 - 4 - 4,5 = 6,5 en el final.
    assert subject["needed_to_pass"] == {"exam_id": final_id, "grade": 6.5}

    # Ponderada (20 %, 30 %, 50 %): (500 - 80 - 135) / 50 = 5,7.
    for exam, weight in zip(subject["exams"], (20, 30, 50)):
        client.patch(f"/api/school/exams/{exam['id']}", json={"weight": weight})
    subject = client.patch(f"/api/school/subjects/{sid}", json={"mode": "weighted"}).json()
    assert subject["needed_to_pass"] == {"exam_id": final_id, "grade": 5.7}

    # Sin peso en el que falta no se puede calcular.
    subject = client.patch(f"/api/school/exams/{final_id}", json={"weight": None}).json()
    assert subject["needed_to_pass"] is None

    # Con dos exámenes sin nota, tampoco.
    client.patch(f"/api/school/exams/{final_id}", json={"weight": 50})
    subject = client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Trabajo", "weight": 10}).json()
    assert subject["needed_to_pass"] is None

    # Con todo calificado ya no hace falta.
    subject = client.patch(f"/api/school/exams/{final_id}", json={"grade": 7}).json()
    trabajo = subject["exams"][3]["id"]
    subject = client.patch(f"/api/school/exams/{trabajo}", json={"grade": 7}).json()
    assert subject["needed_to_pass"] is None


def test_needed_to_pass_limits(client):
    sid = client.post("/api/school/subjects", json={"name": "Dibujo"}).json()["id"]
    client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Lámina", "grade": 9})
    subject = client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Examen"}).json()
    assert subject["needed_to_pass"]["grade"] == 1  # 10 - 9

    client.patch(f"/api/school/exams/{subject['exams'][0]['id']}", json={"grade": 10})
    client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Otra", "grade": 10})
    subject = client.get("/api/school/subjects").json()
    subject = next(s for s in subject if s["id"] == sid)
    assert subject["needed_to_pass"]["grade"] == 0  # aprobado pase lo que pase

    sid = client.post("/api/school/subjects", json={"name": "Latín"}).json()["id"]
    client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Parcial", "grade": 0})
    client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Trabajo", "grade": 1})
    subject = client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Final"}).json()
    assert subject["needed_to_pass"]["grade"] == 14  # ni con un 10


def test_edit_and_delete(client):
    sid = client.post("/api/school/subjects", json={"name": "Inglés"}).json()["id"]
    subject = client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Oral", "grade": 7}).json()
    exam_id = subject["exams"][0]["id"]

    subject = client.patch(f"/api/school/exams/{exam_id}", json={"grade": 8.5, "name": "Speaking"}).json()
    assert subject["exams"][0] == {"id": exam_id, "name": "Speaking", "grade": 8.5, "weight": None}
    assert subject["final_grade"] == 8.5

    # Quitar la nota (null) la deja pendiente.
    subject = client.patch(f"/api/school/exams/{exam_id}", json={"grade": None}).json()
    assert subject["exams"][0]["grade"] is None and subject["final_grade"] is None

    # Notas y pesos fuera de rango se rechazan.
    assert client.patch(f"/api/school/exams/{exam_id}", json={"grade": 11}).status_code == 422
    assert client.patch(f"/api/school/exams/{exam_id}", json={"weight": 150}).status_code == 422

    assert client.delete(f"/api/school/exams/{exam_id}").json()["exams"] == []
    renamed = client.patch(f"/api/school/subjects/{sid}", json={"name": "English"}).json()
    assert renamed["name"] == "English"

    assert client.delete(f"/api/school/subjects/{sid}").status_code == 204
    assert sid not in [s["id"] for s in client.get("/api/school/subjects").json()]
    assert client.delete(f"/api/school/subjects/{sid}").status_code == 404


def test_deleting_a_subject_removes_its_exams(client):
    from sqlmodel import Session, select

    from app.db import engine
    from app.models import Exam

    sid = client.post("/api/school/subjects", json={"name": "Química"}).json()["id"]
    client.post(f"/api/school/subjects/{sid}/exams", json={"name": "Lab", "grade": 6})
    client.delete(f"/api/school/subjects/{sid}")
    with Session(engine) as session:
        assert session.exec(select(Exam).where(Exam.subject_id == sid)).all() == []
