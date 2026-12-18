"""The Word templates a report can be drawn on: the built-in design plus the ones the team uploads.

Their names live in in_report_templates (every member reads, admins write: RLS); the files, next
to the reports this server generates. A template is named everywhere by its key: the built-in
one's, or "word-<id>" for an uploaded one -- and that shape is the only thing that ever becomes a
file name, so a key cannot point outside the folder.
"""
import asyncio
import re
import tempfile
import uuid
from pathlib import Path

from app.config.settings import get_settings
from app.document import word_template
from app.document.word_template import TemplateError
from app.security.context import CurrentUser
from app.services import supabase_rest as db
from app.services.report.document import pdf_of
from app.services.report.sample import sample_specification
from app.services.report.templates import DEFAULT_TEMPLATE_KEY
from app.services.repositories import ReportTemplateRepository

_KEY = re.compile(r"word-[0-9a-f]{12}")
_ID_PREFIX = "tmpl-"
NAME_MAX = 80

_templates = ReportTemplateRepository()


class TemplateNotFound(LookupError):
    pass


def _file_of(key: str) -> Path:
    if not _KEY.fullmatch(key):
        raise TemplateNotFound(key)
    return get_settings().reports_dir / "plantillas" / f"{key}.docx"


def path_for(key: str | None) -> Path | None:
    """The file to draw on; None for the built-in design."""
    if not key or key == DEFAULT_TEMPLATE_KEY:
        return None
    path = _file_of(key)
    if not path.is_file():
        raise TemplateNotFound(key)
    return path


def id_of(key: str | None) -> str | None:
    """in_report_versions.template_id (None: the built-in design)."""
    return f"{_ID_PREFIX}{key}" if key and _KEY.fullmatch(key) else None


def key_of(template_id: str | None) -> str | None:
    key = (template_id or "").removeprefix(_ID_PREFIX)
    return key if _KEY.fullmatch(key) else None


def usable(key: str | None) -> str | None:
    """`key` when a report can be drawn on it now, else None (the built-in design)."""
    try:
        return key if path_for(key) else None
    except TemplateNotFound:
        return None


async def for_conversation(latest_version: dict | None, user: CurrentUser | None) -> str | None:
    """What the assistant draws on: a conversation's report keeps its template; a new one starts
    with the template the user chose as theirs."""
    if latest_version:
        return usable(key_of(latest_version.get("template_id")))
    if user is None:
        return None
    rows = await db.select("in_user_preferences", filters={"auth_user_id": user.auth_id})
    return usable(((rows[0].get("preferences") or {}) if rows else {}).get("default_template"))


async def list_all() -> list[dict]:
    """The built-in design first."""
    templates = [
        {
            "key": row["key"],
            "name": row["name"],
            "description": row.get("description"),
            "uploaded": row["key"] != DEFAULT_TEMPLATE_KEY,
            "available": row["key"] == DEFAULT_TEMPLATE_KEY or usable(row["key"]) is not None,
        }
        for row in await _templates.list_active()
    ]
    return sorted(templates, key=lambda t: t["uploaded"])


async def add(name: str, data: bytes) -> dict:
    name = " ".join(name.split())
    if not name or len(name) > NAME_MAX:
        raise TemplateError(f"Ponle un nombre de hasta {NAME_MAX} caracteres.")
    if any(t["name"].casefold() == name.casefold() for t in await _templates.list_active()):
        raise TemplateError("Ya hay una plantilla con ese nombre. Usa otro, o elimina la anterior.")
    prepared = word_template.prepare(data)
    key = f"word-{uuid.uuid4().hex[:12]}"
    path = _file_of(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(prepared.content)
    try:
        _try_out(path)
        description = (
            "Usa su portada y sus textos, con los datos del informe en los marcadores."
            if prepared.keeps_text
            else "Usa su encabezado, pie de página, estilos y márgenes."
        )
        await _templates.create(id=f"{_ID_PREFIX}{key}", key=key, name=name, description=description)
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    return {"key": key, "name": name, "description": description, "uploaded": True, "available": True,
            "markers": prepared.markers}


def _try_out(path: Path) -> None:
    """Draw a sample report now: better to find out here than after three minutes generating one."""
    with tempfile.TemporaryDirectory() as folder:
        try:
            word_template.build_on_template(sample_specification(), path, Path(folder) / "muestra.docx")
        except Exception as exc:  # noqa: BLE001 - whatever this file breaks, the answer is the same
            raise TemplateError("No se pudo armar un informe con este documento. Guárdalo de nuevo en Word e inténtalo otra vez.") from exc


async def remove(key: str) -> dict:
    """Reports already generated with it keep their own file. The row stays, inactive: their
    versions point to it."""
    path = _file_of(key)
    row = await _templates.deactivate(key)
    if row is None:
        raise TemplateNotFound(key)
    path.unlink(missing_ok=True)
    _preview_source(path).unlink(missing_ok=True)
    _preview_source(path).with_suffix(".pdf").unlink(missing_ok=True)
    return row


def _preview_source(path: Path) -> Path:
    return path.with_name(f"{path.stem}.muestra.docx")


async def preview(key: str) -> Path:
    """The sample report on this template, as PDF (made once per template)."""
    path = path_for(key)
    if path is None:
        raise TemplateNotFound(key)
    sample = _preview_source(path)
    if not sample.is_file():
        word_template.build_on_template(sample_specification(), path, sample)
    return await asyncio.to_thread(pdf_of, sample)
