"""The list of reports (latest generated first), the runs that failed, and what each report was
generated with."""
from datetime import datetime, timedelta, timezone

from tests.conftest import auth_headers, parse_sse_events

NOVEMBER = {"company": "ACME Corp", "start_date": "2026-11-01", "end_date": "2026-11-30"}


def _report(db, n: str, *, created: str, versions: list[tuple[int, str]], conversation=None, **version_fields):
    db.table("in_reports").insert({"id": f"report-{n}", "conversation_id": conversation or f"conv-{n}",
                                   "company": "ACME Corp", "company_id": "acme-corp", "created_at": created})
    for number, at in versions:
        db.table("in_report_versions").insert(
            {"id": f"ver-{n}-{number}", "report_id": f"report-{n}", "version": number, "format": "docx",
             "template_id": None, "change_summary": f"cambio {number}", "created_at": at,
             "specification_json": {"document_control": {"titulo": f"Informe {n}"}}, **version_fields}
        )


def _run(db, id: str, **fields):
    db.table("in_agent_executions").insert(
        {"id": id, "mode": "deterministic", "status": "ready", "request_params": {}, "error_messages": [],
         "llm_metrics": {}, "report_id": None, "report_version_id": None, "triggered_by": None,
         "started_at": datetime.now(timezone.utc).isoformat(), **fields}
    )


def test_reports_are_listed_by_when_they_were_generated(api_client, fake_supabase):
    _report(fake_supabase, "nuevo", created="2026-12-10T00:00:00", versions=[(1, "2026-12-10T00:00:00")])
    # the same company and period again: two reports, both listed
    _report(fake_supabase, "otro", created="2026-12-11T00:00:00", versions=[(1, "2026-12-11T00:00:00")])
    # made long ago, adjusted today
    _report(fake_supabase, "viejo", created="2026-09-01T00:00:00",
            versions=[(1, "2026-09-01T00:00:00"), (2, "2026-12-18T00:00:00")])
    reports = api_client.get("/api/reports", headers=auth_headers(api_client)).json()
    assert [(r["report_id"], r["version"], r["title"]) for r in reports] == [
        ("report-viejo", 2, "Informe viejo"), ("report-otro", 1, "Informe otro"), ("report-nuevo", 1, "Informe nuevo"),
    ]
    assert reports[0]["created_at"] == "2026-12-18T00:00:00"
    assert reports[0]["conversation_id"] == "conv-viejo"
    assert len(api_client.get("/api/reports?limit=1", headers=auth_headers(api_client)).json()) == 1


def test_no_reports(api_client):
    assert api_client.get("/api/reports", headers=auth_headers(api_client)).json() == []


def test_a_request_that_failed_is_listed_with_its_reason(api_client, fake_supabase):
    headers = auth_headers(api_client)
    res = api_client.post("/api/reports/generate", headers=headers, json={**NOVEMBER, "company": "No Existe SA"})
    assert parse_sse_events(res.text)[-1]["status"] == "error"
    old = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()
    _run(fake_supabase, "vieja", status="error", error_messages=["x"], started_at=old)
    _run(fake_supabase, "del-asistente", status="error", error_messages=["x"], mode="conversational")
    _run(fake_supabase, "buena")

    [failed] = api_client.get("/api/reports/failed-runs", headers=headers).json()
    assert failed["request"]["company"] == "No Existe SA"
    assert failed["request"]["end_date"] == "2026-11-30"
    assert "No Existe SA" in failed["error"]
    assert api_client.get("/api/reports", headers=headers).json() == []


def test_details_say_what_a_report_was_generated_with(api_client):
    headers = auth_headers(api_client)
    body = {**NOVEMBER, "start_date": "2025-08-01", "end_date": "2025-08-31", "audience": "Gerencia",
            "risk_level_filter": ["Crítico"], "llm": {"provider": "cloud", "model": "claude-sonnet-5"}}
    result = parse_sse_events(api_client.post("/api/reports/generate", headers=headers, json=body).text)[-1]
    assert result["status"] == "ready", result

    details = api_client.get(f"/api/reports/{result['report']['report_id']}/details", headers=headers).json()
    assert details["company"] == "ACME Corp"
    [version] = details["versions"]
    assert (version["version"], version["format"], version["template"]) == (1, "docx", None)
    run = version["run"]
    assert run["mode"] == "deterministic"
    assert (run["llm"]["provider"], run["llm"]["vendor"], run["llm"]["model"]) == ("Cloud", "Anthropic (Claude)", "claude-sonnet-5")
    assert run["llm"]["requested_provider"] == "Cloud"
    assert run["llm"]["fallback_used"] is False
    assert run["request"]["start_date"] == "2025-08-01"
    assert run["request"]["audience"] == "Gerencia"
    assert run["request"]["risk_level_filter"] == ["Crítico"]
    assert run["generated_by"]
    assert run["duration_ms"] is not None


def test_details_of_each_version_and_of_a_deleted_template(api_client, fake_supabase):
    key = "word-0123456789ab"
    fake_supabase.table("in_report_templates").insert(
        {"id": f"tmpl-{key}", "key": key, "name": "Plantilla 2026", "is_active": False}
    )
    _report(fake_supabase, "a", created="2026-12-10", versions=[(1, "2026-12-10"), (2, "2026-12-11")],
            template_id=f"tmpl-{key}")
    _run(fake_supabase, "e2", report_id="report-a", report_version_id="ver-a-2", mode="conversational",
         llm_provider="local", model="qwen3:8b", fallback_used=True, fallback_reason="Tiempo agotado",
         llm_metrics={"requested_provider": "auto"})
    versions = api_client.get("/api/reports/report-a/details", headers=auth_headers(api_client)).json()["versions"]
    assert [v["version"] for v in versions] == [2, 1]
    assert versions[0]["template"] == {"name": "Plantilla 2026", "deleted": True}
    assert versions[0]["change_summary"] == "cambio 2"
    assert versions[0]["run"]["llm"]["provider"] == "Local"
    assert versions[0]["run"]["llm"]["fallback_reason"] == "Tiempo agotado"
    # nothing was recorded for the first one: it says so instead of showing today's configuration
    assert versions[1]["run"] is None


def test_details_need_a_session_and_an_existing_report(api_client):
    assert api_client.get("/api/reports/report-x/details").status_code == 401
    assert api_client.get("/api/reports/failed-runs").status_code == 401
    assert api_client.get("/api/reports/report-x/details", headers=auth_headers(api_client)).status_code == 404
