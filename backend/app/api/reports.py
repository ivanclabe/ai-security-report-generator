import asyncio
import json
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sse_starlette.sse import EventSourceResponse

from app.api.deps import get_conversation_service
from app.auth import require_user
from app.schemas.api import LLMSelectionIn
from app.security.context import CurrentUser
from app.services import audit, exchange_rate, llm_runtime
from app.services.conversation_service import ConversationService
from app.services.report import run_details
from app.services.report.document import DocumentGenerationError, pdf_of
from app.services.report.request import ReportRequest


class GenerateReportBody(ReportRequest):
    llm: LLMSelectionIn | None = None

router = APIRouter(prefix="/api/reports", tags=["reports"], dependencies=[Depends(require_user)])


@router.post("/generate")
async def generate_report(
    body: GenerateReportBody,
    service: ConversationService = Depends(get_conversation_service),
    user: CurrentUser = Depends(require_user),
):
    """Modalidad 1 (formulario/determinístico) -- see DETERMINISTIC_FLOW.md.
    Registered before /{report_id} so the literal path "generate" isn't
    swallowed by that dynamic route."""

    await audit.record(
        "report.generation_requested",
        module="informes",
        context={"company": body.company or body.company_id, "period": f"{body.start_date} a {body.end_date}",
                 "report_type": body.report_type, "template": body.template, "format": body.format,
                 "llm": body.llm.model_dump() if body.llm else "predeterminado"},
    )
    request = ReportRequest(**body.model_dump(exclude={"llm"}))
    selection = await llm_runtime.selection_for(
        body.llm.provider if body.llm else None, body.llm.model if body.llm else None, user
    )

    async def event_generator():
        async for event in service.generate_report_deterministic(request, user=user, llm=selection):
            yield {"event": event["event"], "data": json.dumps(event, default=str)}

    return EventSourceResponse(event_generator())


@router.get("")
async def list_reports(limit: int = 20, service: ConversationService = Depends(get_conversation_service)):
    """Latest version of each report, the most recently generated first."""
    return await service.list_recent_reports(max(1, min(limit, 50)))


@router.get("/failed-runs")
async def list_failed_runs():
    """Form requests of the last days that ended without a report. Before /{report_id}."""
    return await run_details.failed_runs()


@router.get("/{report_id}/details")
async def get_report_details(report_id: str, service: ConversationService = Depends(get_conversation_service)):
    """What each version was generated with: AI, template, data requested, who and how long."""
    report = await service.get_report(report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    versions = await run_details.of_report(report_id)
    has_cost = any(v["run"] and v["run"]["estimated_cost_usd"] for v in versions)
    return {"report_id": report_id, "company": report.get("company"), "versions": versions,
            "exchange_rate": await exchange_rate.current() if has_cost else None}


@router.get("/{report_id}")
async def get_report(report_id: str, service: ConversationService = Depends(get_conversation_service)):
    report = await service.get_report(report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    latest = await service.get_latest_version(report_id)
    return {**report, "latest_version": latest}


async def _latest_document(report_id: str, service: ConversationService) -> tuple[dict, dict, Path]:
    report = await service.get_report(report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    latest = await service.get_latest_version(report_id)
    if not latest:
        raise HTTPException(status_code=404, detail="No document has been generated yet")

    file_path = Path(latest["file_path"])
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="El archivo de este informe ya no está en el servidor. Genéralo de nuevo.")
    return report, latest, file_path


@router.get("/{report_id}/preview")
async def preview_report(report_id: str, service: ConversationService = Depends(get_conversation_service)):
    """The document as PDF, to review it before downloading: a conversion of the very file
    /download returns, so what is reviewed is what is delivered."""
    report, latest, file_path = await _latest_document(report_id, service)
    try:
        pdf = await asyncio.to_thread(pdf_of, file_path)
    except DocumentGenerationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from None
    await audit.record(
        "report.previewed",
        module="informes",
        resource_type="report",
        resource_id=report_id,
        context={"version": latest["version"], "company": report.get("company")},
    )
    return FileResponse(path=pdf, media_type="application/pdf", headers={"Cache-Control": "private, no-store"})


@router.get("/{report_id}/download")
async def download_report(report_id: str, service: ConversationService = Depends(get_conversation_service)):
    report, latest, file_path = await _latest_document(report_id, service)

    # Determined from the actual file on disk, not a hardcoded assumption -- format
    # is per-version (a report can have a .docx v1 and a .pdf v2), see DocumentService.
    extension = file_path.suffix.lstrip(".") or "docx"
    media_type = (
        "application/pdf"
        if extension == "pdf"
        else "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
    filename = f"{report.get('company') or 'security-report'}-v{latest['version']}.{extension}".replace(" ", "-")
    await audit.record(
        "report.downloaded",
        module="informes",
        resource_type="report",
        resource_id=report_id,
        context={"version": latest["version"], "format": extension, "company": report.get("company")},
    )
    return FileResponse(path=file_path, media_type=media_type, filename=filename)
