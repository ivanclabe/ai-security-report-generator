"""Uploaded Word templates: what is accepted, what is kept, and what the report looks like on them."""
import io
import shutil
import zipfile

import pytest
from docx import Document
from docx.enum.section import WD_SECTION
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import RGBColor

from app.document import report_art, word_template
from app.document.look import current_look, readable_under_white
from app.document.word_template import TemplateError, build_on_template, prepare
from app.services.report import word_templates
from app.services.report.sample import sample_specification
from tests.conftest import auth_headers, parse_sse_events

DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
GENERATE = {"company": "ACME Corp", "start_date": "2025-08-01", "end_date": "2025-08-31"}


def _bytes(document) -> bytes:
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def _document(*paragraphs: str):
    document = Document()
    for text in paragraphs:
        document.add_paragraph(text)
    return document


def _rezip(data: bytes, changes: dict[str, bytes]) -> bytes:
    """The same package with some entries replaced or added."""
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as source, zipfile.ZipFile(out, "w") as target:
        for entry in source.namelist():
            if entry not in changes:
                target.writestr(entry, source.read(entry))
        for name, content in changes.items():
            target.writestr(name, content)
    return out.getvalue()


def _build(data: bytes, tmp_path, spec=None):
    template = tmp_path / "t.docx"
    template.write_bytes(prepare(data).content)
    return Document(str(build_on_template(spec or sample_specification(), template, tmp_path / "out.docx")))


def _all_text(document) -> str:
    return "\n".join("".join(t.text or "" for t in p.iter(qn("w:t"))) for p in document.element.body.iter(qn("w:p")))


# ---- what is accepted ----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("data", "reason"),
    [
        (b"", "No es un documento de Word"),
        (b"%PDF-1.7 not a word file", "No es un documento de Word"),
        (b"\xd0\xcf\x11\xe0" + b"\0" * 64, "Word antiguo"),
        (b"x" * (word_template.MAX_BYTES + 1), "pesa más"),
    ],
)
def test_rejects_what_is_not_a_docx(data, reason):
    with pytest.raises(TemplateError, match=reason):
        prepare(data)


def test_rejects_macros_and_dotx_and_embedded_objects():
    data = _bytes(_document("{{contenido}}"))
    types = zipfile.ZipFile(io.BytesIO(data)).read("[Content_Types].xml")
    with pytest.raises(TemplateError, match="macros"):
        prepare(_rezip(data, {"word/vbaProject.bin": b"x"}))
    with pytest.raises(TemplateError, match="dotx"):
        prepare(_rezip(data, {"[Content_Types].xml": types.replace(b"document.main+xml", b"template.main+xml")}))
    with pytest.raises(TemplateError, match="incrustados"):
        prepare(_rezip(data, {"word/embeddings/oleObject1.bin": b"x"}))


def test_rejects_content_that_lives_outside_the_file():
    """The server converts these documents: it must not be made to read other files or addresses."""
    linked = _document("{{contenido}}")
    linked.part.relate_to("http://10.0.0.1/logo.png", RT.IMAGE, is_external=True)
    with pytest.raises(TemplateError, match="de fuera"):
        prepare(_bytes(linked))

    field = _document("{{contenido}}")
    instruction = OxmlElement("w:instrText")
    instruction.text = ' INCLUDETEXT "/etc/passwd" '
    field.paragraphs[0].add_run()._r.append(instruction)
    with pytest.raises(TemplateError, match="otros archivos"):
        prepare(_bytes(field))


def test_accepts_hyperlinks_and_forgets_the_path_of_the_original_template():
    document = _document("{{contenido}}")
    document.part.relate_to("https://example.com/link", RT.HYPERLINK, is_external=True)
    instruction = OxmlElement("w:instrText")
    instruction.text = ' HYPERLINK "https://example.com/link" '
    document.paragraphs[0].add_run()._r.append(instruction)
    settings = document.settings
    settings_part = next(r.target_part for r in document.part.rels.values() if r.reltype == RT.SETTINGS)
    r_id = settings_part.relate_to("file:///C:/Users/alguien/Normal.dotm", RT.SETTINGS.replace("settings", "attachedTemplate"), is_external=True)
    attached = OxmlElement("w:attachedTemplate")
    attached.set(qn("r:id"), r_id)
    settings.element.insert(0, attached)
    stored = zipfile.ZipFile(io.BytesIO(prepare(_bytes(document)).content))
    assert not any(b"alguien" in stored.read(name) for name in stored.namelist())


@pytest.mark.parametrize(
    ("paragraphs", "reason"),
    [
        (["{{compañia}}"], "No reconozco {{compañia}}"),
        (["Aquí va {{contenido}}"], "solo en su propio párrafo"),
        (["{{contenido}}", "{{contenido}}"], "más de una vez"),
    ],
)
def test_explains_markers_that_cannot_work(paragraphs, reason):
    with pytest.raises(TemplateError, match=reason):
        prepare(_bytes(_document(*paragraphs)))


def test_block_markers_do_not_work_in_a_header():
    document = _document("{{empresa}}")
    document.sections[0].header.paragraphs[0].text = "{{contenido}}"
    with pytest.raises(TemplateError, match="solo en su propio párrafo"):
        prepare(_bytes(document))


# ---- what is kept -----------------------------------------------------------------------------------


def test_without_markers_nothing_written_before_survives():
    """Uploading last month's report as the template must never leak it into the next client's."""
    old = _document("Informe de CLIENTE-ANTERIOR")
    old.add_picture(io.BytesIO(report_art.objective_art()))
    old.add_comment(old.paragraphs[0].runs, text="nota sobre CLIENTE-ANTERIOR", author="x")
    old.sections[0].header.paragraphs[0].text = "Membrete de la firma"
    old.add_section(WD_SECTION.NEW_PAGE)  # it has no header of its own: shows the first section's
    old.add_paragraph("Más de CLIENTE-ANTERIOR")

    prepared = prepare(_bytes(old))
    assert prepared.markers == [] and not prepared.keeps_text
    stored = zipfile.ZipFile(io.BytesIO(prepared.content))
    assert not any(b"CLIENTE-ANTERIOR" in stored.read(name) for name in stored.namelist())
    assert not [n for n in stored.namelist() if "media/" in n or "thumbnail" in n or "comments" in n]
    assert Document(io.BytesIO(prepared.content)).sections[0].header.paragraphs[0].text == "Membrete de la firma"


def test_letterhead_gets_the_whole_report(tmp_path):
    document = Document()
    document.sections[0].header.paragraphs[0].text = "Membrete de la firma"
    built = _build(_bytes(document), tmp_path)
    text = _all_text(built)
    for expected in ("Empresa de Ejemplo", "Índice", "Título", "1. OBJETIVO", "3. RESUMEN DE ALARMAS",
                     "EJEMPLO-0001", "11. RECOMENDACIONES"):
        assert expected in text
    assert built.sections[0].header.paragraphs[0].text == "Membrete de la firma"


def test_markers_are_filled_wherever_they_are(tmp_path):
    document = _document("", "Antes", "{{ Contenido }}", "Después")
    split = document.paragraphs[0]  # Word splits text into runs as it pleases
    for piece in ("Cliente: {{emp", "re", "sa}} · {{período}}"):
        split.add_run(piece)
    document.sections[0].footer.paragraphs[0].text = "{{código}} / {{clasificacion}}"
    table = document.add_table(rows=1, cols=1)
    table.cell(0, 0).text = "{{fecha_fin}}"

    built = _build(_bytes(document), tmp_path)
    text = _all_text(built)
    assert "Cliente: Empresa de Ejemplo · 01 de enero de 2026 al 31 de enero de 2026" in text
    assert "{{" not in text
    assert text.index("Antes") < text.index("1. OBJETIVO") < text.index("11. RECOMENDACIONES") < text.index("Después")
    assert built.tables[-1].cell(0, 0).text == "31 de enero de 2026"
    assert built.sections[0].footer.paragraphs[0].text == "GCB-FR-14 / SECRETO"


def test_a_cover_without_the_content_marker_gets_the_chapters_at_the_end(tmp_path):
    text = _all_text(_build(_bytes(_document("Portada de {{empresa}}")), tmp_path))
    assert text.index("Portada de Empresa de Ejemplo") < text.index("1. OBJETIVO")


def test_takes_fonts_and_color_from_the_template_but_never_the_risk_colors(tmp_path):
    document = _document("{{contenido}}")
    document.styles["Heading 1"].font.color.rgb = RGBColor(0x1F, 0x4E, 0x9E)
    built = _build(_bytes(document), tmp_path)
    xml = built.element.xml
    assert 'w:fill="1F4E9E"' in xml and 'w:fill="0B5D33"' not in xml
    assert 'w:fill="FF0000"' in xml
    assert "Poppins" not in xml and "Calibri" not in xml
    assert current_look.get().from_template is False  # the next built-in report is not affected


BOX = ["CÓDIGO", "PÁGINA", "GCB-FR-14", "1 de 1", "VERSIÓN", "FECHA", "03", "23/05/2025", "SECRETO"]


def _control_boxes(document) -> list[list[str]]:
    """The text of each table in the document's footers, merged cells once."""
    parts = {r.target_part for r in document.part.rels.values() if r.reltype == RT.FOOTER}
    return [["".join(t.text for t in tc.iter(qn("w:t"))) for tc in table.iter(qn("w:tc"))]
            for part in parts for table in part.element.iter(qn("w:tbl"))]


def test_every_page_gets_the_control_box_but_not_the_template_s_cover(tmp_path):
    document = _document("Portada", "{{contenido}}")
    first = document.sections[0]
    first.different_first_page_header_footer = True
    first.footer.paragraphs[0].text = "Código postal 110111"  # an address is not the form's code
    document.settings.odd_and_even_pages_header_footer = True
    document.add_section(WD_SECTION.NEW_PAGE)  # linked to the first one: must not repeat it
    built = _build(_bytes(document), tmp_path)
    assert _control_boxes(built) == [BOX, BOX]  # odd and even pages
    footer = built.sections[0].footer
    assert footer.paragraphs[0].text == "Código postal 110111"
    assert "PAGE" in footer.tables[0]._tbl.xml and "NUMPAGES" in footer.tables[0]._tbl.xml
    assert not built.sections[0].first_page_footer.tables


def test_a_second_section_with_its_own_footer_gets_the_box_too(tmp_path):
    document = _document("{{contenido}}")
    document.add_section(WD_SECTION.NEW_PAGE).footer.is_linked_to_previous = False
    assert _control_boxes(_build(_bytes(document), tmp_path)) == [BOX, BOX]


@pytest.mark.parametrize("footer", ["{{codigo}} · {{clasificacion}}", "CÓDIGO GCB-FR-14"])
def test_a_template_with_its_own_control_data_does_not_get_a_second_box(footer, tmp_path):
    document = _document("{{contenido}}")
    document.sections[0].footer.paragraphs[0].text = footer
    assert _control_boxes(_build(_bytes(document), tmp_path)) == []


def test_light_brand_colors_are_darkened_for_white_text():
    assert readable_under_white("1F4E9E") == "1F4E9E"
    assert readable_under_white("FFD54A") != "FFD54A"


def test_works_on_a_document_that_lacks_styles_and_numbering(tmp_path):
    document = _document("{{contenido}}")
    for name in ("List Bullet", "Table Grid", "Heading 2"):
        document.styles.element.remove(document.styles[name].element)
    part = document.part
    for r_id, rel in list(part.rels.items()):
        if rel.reltype == RT.NUMBERING:
            part.rels.pop(r_id)
    built = _build(_bytes(document), tmp_path)
    bullets = [p.text for p in built.paragraphs if p.style.name == "List Bullet"]
    assert "Recomendación de ejemplo." in bullets
    num_id = built.styles["List Bullet"].element.pPr.numPr.numId.val
    assert str(num_id) in {n.get(qn("w:numId")) for n in built.part.numbering_part.element.findall(qn("w:num"))}


def test_the_example_is_a_valid_template():
    assert set(prepare(word_template.example()).markers) >= {"contenido", "indice", "control", "empresa", "logo", "periodo"}


# ---- the API ------------------------------------------------------------------------------------------


def _upload(client, headers, name="Plantilla ACME", data=None):
    return client.post("/api/report-templates", params={"name": name}, content=data or word_template.example(),
                       headers={**headers, "Content-Type": DOCX})


def test_upload_list_generate_and_delete(api_client, fake_supabase):
    headers = auth_headers()
    response = _upload(api_client, headers)
    assert response.status_code == 201
    key = response.json()["key"]
    listed = api_client.get("/api/report-templates", headers=headers).json()
    assert [t for t in listed if t["uploaded"]] == [
        {"key": key, "name": "Plantilla ACME", "description": response.json()["description"], "uploaded": True, "available": True}
    ]
    assert _upload(api_client, headers, name="plantilla acme").status_code == 422  # same name

    stream = api_client.post("/api/reports/generate", json={**GENERATE, "template": key}, headers=headers)
    report = parse_sse_events(stream.text)[-1]["report"]
    version = fake_supabase.table("in_report_versions").rows[-1]
    assert version["template_id"] == f"tmpl-{key}"
    downloaded = api_client.get(f"/api/reports/{report['report_id']}/download", headers=headers)
    document = Document(io.BytesIO(downloaded.content))
    assert _control_boxes(document) == [BOX]

    assert api_client.delete(f"/api/report-templates/{key}", headers=headers).status_code == 204
    assert not [t for t in api_client.get("/api/report-templates", headers=headers).json() if t["uploaded"]]
    assert api_client.get(f"/api/reports/{report['report_id']}/download", headers=headers).status_code == 200
    stream = api_client.post("/api/reports/generate", json={**GENERATE, "template": key}, headers=headers)
    assert "ya no está disponible" in parse_sse_events(stream.text)[-1]["message"]
    assert [a["action"] for a in fake_supabase.audit() if a["action"].startswith("template.")] == [
        "template.uploaded", "template.uploaded", "template.deleted",
    ]


def test_only_admins_change_templates(api_client):
    headers = auth_headers(role="operator")
    assert _upload(api_client, headers).status_code == 403
    assert api_client.delete("/api/report-templates/word-000000000000", headers=headers).status_code == 403
    assert api_client.get("/api/report-templates", headers=headers).status_code == 200
    assert api_client.get("/api/report-templates").status_code == 401


def test_a_rejected_file_leaves_nothing_behind(api_client, isolated_settings):
    response = _upload(api_client, auth_headers(), data=b"no es un docx")
    assert response.status_code == 422 and "No es un documento de Word" in response.json()["detail"]
    assert not list(word_templates._file_of("word-000000000000").parent.glob("*"))


@pytest.mark.parametrize("key", ["../../etc/passwd", "word-../../../x", "word-ABCDEF123456", "csoc"])
def test_a_key_never_becomes_an_arbitrary_path(key):
    with pytest.raises(word_templates.TemplateNotFound):
        word_templates.path_for(key)
    assert word_templates.usable(key) is None


async def test_the_assistant_keeps_the_reports_template_or_uses_the_users_own(api_client, fake_supabase):
    from app.security.context import CurrentUser

    key = _upload(api_client, auth_headers()).json()["key"]
    user = CurrentUser(auth_id="u1", member_id="m1", email=None, role="operator", display_name=None)
    assert await word_templates.for_conversation(None, user) is None
    await fake_supabase.insert("in_user_preferences", {"auth_user_id": "u1", "preferences": {"default_template": key}})
    assert await word_templates.for_conversation(None, user) == key
    assert await word_templates.for_conversation({"template_id": None}, user) is None
    assert await word_templates.for_conversation({"template_id": f"tmpl-{key}"}, user) == key


needs_soffice = pytest.mark.skipif(shutil.which("soffice") is None, reason="LibreOffice not installed")


@needs_soffice
def test_previews_are_pdfs_of_the_same_document(api_client, fake_supabase):
    headers = auth_headers()
    key = _upload(api_client, headers).json()["key"]
    sample = api_client.get(f"/api/report-templates/{key}/preview", headers=headers)
    assert sample.status_code == 200 and sample.content[:4] == b"%PDF"
    assert sample.headers["cache-control"] == "private, no-store"

    stream = api_client.post("/api/reports/generate", json=GENERATE, headers=headers)
    report_id = parse_sse_events(stream.text)[-1]["report"]["report_id"]
    preview = api_client.get(f"/api/reports/{report_id}/preview", headers=headers)
    assert preview.headers["content-type"] == "application/pdf" and preview.content[:4] == b"%PDF"
    assert fake_supabase.audit("report.previewed")
    # the download is still the Word file
    assert api_client.get(f"/api/reports/{report_id}/download", headers=headers).content[:2] == b"PK"


def test_preview_says_why_when_it_cannot_convert(api_client, monkeypatch):
    headers = auth_headers()
    stream = api_client.post("/api/reports/generate", json=GENERATE, headers=headers)
    report_id = parse_sse_events(stream.text)[-1]["report"]["report_id"]
    monkeypatch.setattr(shutil, "which", lambda _name: None)
    response = api_client.get(f"/api/reports/{report_id}/preview", headers=headers)
    assert response.status_code == 503 and "LibreOffice" in response.json()["detail"]
    assert api_client.get("/api/reports/nope/preview", headers=headers).status_code == 404
