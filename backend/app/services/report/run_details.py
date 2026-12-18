"""What a report was generated with, read back from the execution trail (in_agent_executions)
and from the version itself. Only what was recorded: a value nobody wrote down is null, never
filled in with today's configuration.
"""
from datetime import datetime, timedelta, timezone

from app.llm.registry import ADAPTER_CLASSES
from app.llm.types import PROVIDER_LABELS
from app.services import supabase_rest as db
from app.services.report import word_templates
from app.services.report.cost_estimation import cost_of_run
from app.services.repositories import ReportRepository, ReportTemplateRepository

FAILED_RUNS_DAYS = 7
_REQUEST_FIELDS = ("start_date", "end_date", "audience", "focus_categories", "risk_level_filter", "report_requirements")


def _llm(run: dict) -> dict:
    metrics = run.get("llm_metrics") or {}
    provider, requested = run.get("llm_provider"), metrics.get("requested_provider")
    adapter = ADAPTER_CLASSES.get(metrics.get("vendor"))
    return {
        "provider": PROVIDER_LABELS.get(provider, provider),
        "vendor": adapter.label if adapter else None,
        "model": run.get("model"),
        "requested_provider": PROVIDER_LABELS.get(requested, requested),
        "fallback_used": bool(run.get("fallback_used")),
        "fallback_reason": run.get("fallback_reason"),
        "input_tokens": metrics.get("input_tokens"),
        "output_tokens": metrics.get("output_tokens"),
        "latency_ms": metrics.get("latency_ms"),
    }


async def _template(template_id: str | None) -> dict | None:
    """None: the built-in design."""
    if word_templates.key_of(template_id) is None:
        return None
    row = await ReportTemplateRepository().get(template_id)
    return {"name": row["name"] if row else None, "deleted": not (row and row.get("is_active"))}


async def _member_name(member_id: str | None) -> str | None:
    """RLS: admins see everyone's name, the rest only their own."""
    rows = await db.select("in_users", filters={"id": member_id}) if member_id else []
    return (rows[0].get("display_name") or rows[0].get("username")) if rows else None


async def of_report(report_id: str) -> list[dict]:
    """One entry per version, newest first. `run` is null for versions with no recorded execution."""
    versions = await ReportRepository().list_version_headers(report_id)
    runs, _ = await db.query("in_agent_executions", [("report_id", f"eq.{report_id}")])
    run_of = {r["report_version_id"]: r for r in runs}
    names = {m: await _member_name(m) for m in {r.get("triggered_by") for r in runs}}
    templates = {t: await _template(t) for t in {v.get("template_id") for v in versions}}

    details = []
    for version in versions:
        run = run_of.get(version["id"])
        params = (run or {}).get("request_params") or {}
        details.append(
            {
                "version": version["version"],
                "created_at": version["created_at"],
                "title": version.get("title"),
                "format": version.get("format") or "docx",
                "template": templates[version.get("template_id")],
                "change_summary": version.get("change_summary"),
                "run": run
                and {
                    "mode": run["mode"],
                    "llm": _llm(run),
                    "request": {field: params.get(field) for field in _REQUEST_FIELDS},
                    "generated_by": names[run.get("triggered_by")],
                    "duration_ms": run.get("duration_ms"),
                    "estimated_cost_usd": cost_of_run(run),
                    "system_version": run.get("system_version"),
                },
            }
        )
    return details


async def failed_runs() -> list[dict]:
    """Requests made with the form that ended without a report. The assistant's failures are
    already in their conversation."""
    since = (datetime.now(timezone.utc) - timedelta(days=FAILED_RUNS_DAYS)).isoformat()
    rows, _ = await db.query(
        "in_agent_executions",
        [
            ("select", "id,request_params,error_messages,started_at"),
            ("mode", "eq.deterministic"),
            ("status", "eq.error"),
            ("started_at", f"gte.{since}"),
            ("order", "started_at.desc"),
            ("limit", "50"),
        ],
    )
    return [
        {
            "run_id": row["id"],
            "created_at": row["started_at"],
            "request": row.get("request_params") or {},
            "error": (row.get("error_messages") or [None])[0],
        }
        for row in rows
    ]
