"""Word templates for the reports: every member lists and previews them; admins add and remove
them (the database enforces the same rule, see in_report_templates' policies)."""
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse, Response

from app.auth import require_admin, require_user
from app.document import word_template
from app.document.word_template import TemplateError
from app.schemas.api import ReportTemplateOut, TemplateMarkersOut, UploadedTemplateOut
from app.services import audit
from app.services.report import word_templates
from app.services.report.document import DocumentGenerationError

router = APIRouter(prefix="/api/report-templates", tags=["report-templates"], dependencies=[Depends(require_user)])

DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
# reports and templates are confidential: browsers and proxies must not keep copies
NO_STORE = {"Cache-Control": "private, no-store"}


@router.get("", response_model=list[ReportTemplateOut])
async def list_report_templates():
    return await word_templates.list_all()


@router.get("/markers", response_model=TemplateMarkersOut)
async def list_markers():
    """What can be written in a template, for the upload dialog."""
    return {
        "blocks": [{"name": k, "description": v} for k, v in word_template.BLOCK_MARKERS.items()],
        "texts": [{"name": k, "description": v} for k, v in word_template.TEXT_MARKERS.items()],
    }


@router.get("/example")
async def download_example():
    return Response(word_template.example(), media_type=DOCX, headers=NO_STORE)


async def _read_limited(request: Request) -> bytes:
    """The body, without ever holding more than the limit in memory."""
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > word_template.MAX_BYTES:
            raise HTTPException(413, f"El archivo pesa más de {word_template.MAX_BYTES // 1024 // 1024} MB.")
    return bytes(data)


@router.post("", response_model=UploadedTemplateOut, status_code=201, dependencies=[Depends(require_admin)])
async def upload_template(request: Request, name: str = Query(max_length=200)):
    """The .docx is the request body itself (no form around it)."""
    data = await _read_limited(request)
    try:
        template = await word_templates.add(name, data)
    except TemplateError as exc:
        await audit.record("template.uploaded", module="informes", result="failure",
                           context={"name": name, "reason": str(exc), "bytes": len(data)})
        raise HTTPException(422, str(exc)) from None
    await audit.record("template.uploaded", module="informes", resource_type="report_template",
                       resource_id=template["key"], context={"name": template["name"], "bytes": len(data)})
    return template


@router.get("/{key}/preview")
async def preview_template(key: str):
    """A sample report (fictional data) drawn on the template, as PDF."""
    try:
        path = await word_templates.preview(key)
    except word_templates.TemplateNotFound:
        raise HTTPException(404, "Esta plantilla ya no está disponible.") from None
    except DocumentGenerationError as exc:
        raise HTTPException(503, str(exc)) from None
    return FileResponse(path, media_type="application/pdf", headers=NO_STORE)


@router.delete("/{key}", status_code=204, dependencies=[Depends(require_admin)])
async def delete_template(key: str):
    try:
        row = await word_templates.remove(key)
    except word_templates.TemplateNotFound:
        raise HTTPException(404, "Esta plantilla ya no existe.") from None
    await audit.record("template.deleted", module="informes", resource_type="report_template", resource_id=key,
                       context={"name": row.get("name")})
