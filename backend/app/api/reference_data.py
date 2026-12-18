"""Read-only reference data behind the report form (empresa) -- see DETERMINISTIC_FLOW.md.
The templates it offers are in report_templates.py."""
from fastapi import APIRouter, Depends

from app.auth import require_user
from app.schemas.api import CompanyOut
from app.services.company_registry import get_company_registry

router = APIRouter(prefix="/api", tags=["reference-data"], dependencies=[Depends(require_user)])


@router.get("/companies", response_model=list[CompanyOut])
async def list_companies():
    """The client's official company list (company registry, in_companies)."""
    companies = await get_company_registry().list_active()
    return [
        {"id": c.id, "name": c.name, "logo_key": c.logo_key, "consecutivo": c.consecutivo} for c in companies
    ]

