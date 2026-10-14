"""Suscripciones: alta, edición y los totales al mes y al año."""


def _empty(client):
    """La BD de pruebas es compartida: cada test parte sin suscripciones."""
    for s in client.get("/api/subscriptions").json()["subscriptions"]:
        client.delete(f"/api/subscriptions/{s['id']}")


def test_totals_mix_monthly_and_yearly(client):
    _empty(client)
    summary = client.get("/api/subscriptions").json()
    assert summary == {"subscriptions": [], "monthly_total": 0, "yearly_total": 0}

    client.post("/api/subscriptions", json={"name": "Spotify", "amount": 10.99})
    summary = client.post("/api/subscriptions", json={"name": "iCloud+", "amount": 36, "period": "year"}).json()

    assert [s["name"] for s in summary["subscriptions"]] == ["Spotify", "iCloud+"]
    assert summary["subscriptions"][0]["period"] == "month"
    # 10,99 · 12 + 36 = 167,88 al año → 13,99 al mes.
    assert summary["yearly_total"] == 167.88
    assert summary["monthly_total"] == 13.99


def test_edit_and_delete(client):
    _empty(client)
    summary = client.post("/api/subscriptions", json={"name": "Netflix", "amount": 12}).json()
    sid = summary["subscriptions"][0]["id"]

    summary = client.patch(f"/api/subscriptions/{sid}", json={"period": "year", "name": " Netflix 4K "}).json()
    assert summary["subscriptions"][0] == {"id": sid, "name": "Netflix 4K", "amount": 12, "period": "year"}
    assert summary["yearly_total"] == 12 and summary["monthly_total"] == 1

    # Importes negativos, periodos raros o nombres vacíos se rechazan.
    assert client.patch(f"/api/subscriptions/{sid}", json={"amount": -1}).status_code == 422
    assert client.patch(f"/api/subscriptions/{sid}", json={"period": "week"}).status_code == 422
    assert client.post("/api/subscriptions", json={"name": ""}).status_code == 422

    summary = client.delete(f"/api/subscriptions/{sid}").json()
    assert summary["subscriptions"] == [] and summary["yearly_total"] == 0
    assert client.delete(f"/api/subscriptions/{sid}").status_code == 404
