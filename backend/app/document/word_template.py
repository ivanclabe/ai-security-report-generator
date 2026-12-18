"""Word templates the team uploads: a .docx the report is drawn on.

The template decides how the report looks -- letterhead, cover, styles, margins, accent color --
and the data decides what it says. Two kinds of file work:

* **With markers** ({{empresa}}, {{periodo}}, {{contenido}}...): its text stays and each marker is
  filled in. {{contenido}}, {{indice}} and {{control}} stand alone in a paragraph and become the
  chapters, the index and the document-control table.
* **Without markers** (a letterhead, or last month's report): only its header, footer, styles and
  margins are used. The text is removed from the stored copy, so nothing written for another
  client or period can end up in a new report.

Either way the footer gets the control box (code, page, version, date, classification) unless the
template's header or footer already has that data.

An uploaded file is untrusted: `prepare` accepts it only as a plain document (no macros, embedded
objects or links to outside content) and stores a cleaned copy, never the original bytes.
"""
import io
import re
import unicodedata
import zipfile
from collections.abc import Callable, Iterator
from copy import deepcopy
from dataclasses import dataclass
from pathlib import Path
from types import SimpleNamespace

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.opc.part import PartFactory
from docx.oxml import parse_xml
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor
from docx.text.paragraph import Paragraph
from lxml import etree

from app.document import docx_builder as builder
from app.document.look import Look, current_look, darker, lighter, readable_under_white
from app.schemas.report_spec import ReportSpecification

MAX_BYTES = 10 * 1024 * 1024
_MAX_UNCOMPRESSED = 100 * 1024 * 1024
_MAX_ENTRIES = 3000

BLOCK_MARKERS = {
    "contenido": "Los capítulos del informe, con sus tablas y gráficos",
    "indice": "El índice con los números de página",
    "control": "La tabla de control del documento (versión, revisión y aprobación)",
}
TEXT_MARKERS = {
    "empresa": "Nombre de la empresa",
    "logo": "Logo de la empresa; si no hay uno cargado, su nombre",
    "periodo": "Fechas que cubre el informe",
    "fecha_inicio": "Primer día del período",
    "fecha_fin": "Último día del período",
    "titulo": "Título del informe",
    "autor": "Quién lo generó",
    "fecha": "Fecha de generación",
    "version": "Versión del documento",
    "codigo": "Código del formato",
    "clasificacion": "Clasificación del documento",
}

_MARKER = re.compile(r"\{\{\s*([^{}]{1,40}?)\s*\}\}")
_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_OUTSIDE_FIELDS = re.compile(r"\b(INCLUDETEXT|INCLUDEPICTURE|DDEAUTO|DDE|DATABASE|LINK)\b", re.IGNORECASE)
_ACCENT = "0B5D33"


class TemplateError(ValueError):
    """The file cannot be used; the message says why and what to do, in the user's words."""


@dataclass(frozen=True)
class PreparedTemplate:
    content: bytes
    markers: list[str]  # the ones found, in the order they are documented

    @property
    def keeps_text(self) -> bool:
        return bool(self.markers)


# ---- upload ---------------------------------------------------------------------------------------


def prepare(data: bytes) -> PreparedTemplate:
    """Validate an uploaded file and return the copy to store."""
    _check_package(data)
    try:
        document = Document(io.BytesIO(data))
    except Exception as exc:  # noqa: BLE001 - python-docx raises many types for a damaged file
        raise TemplateError("No se pudo abrir el archivo. Ábrelo en Word, guárdalo de nuevo como .docx e inténtalo otra vez.") from exc

    _drop_attached_template(document)
    package = document.part.package
    for r_id, rel in list(package.rels.items()):
        if rel.reltype.endswith("/thumbnail"):  # a picture of the first page as it was
            package.rels.pop(r_id)
    _reject_outside_content(document)

    found = _check_markers(document)
    if not _has_body_markers(document):
        _strip_body(document)
    buffer = io.BytesIO()
    document.save(buffer)
    return PreparedTemplate(buffer.getvalue(), [m for m in (*BLOCK_MARKERS, *TEXT_MARKERS) if m in found])


def _check_package(data: bytes) -> None:
    if len(data) > MAX_BYTES:
        raise TemplateError(f"El archivo pesa más de {MAX_BYTES // 1024 // 1024} MB. Reduce el tamaño de sus imágenes.")
    if data[:4] == b"\xd0\xcf\x11\xe0":
        raise TemplateError("Es un Word antiguo (.doc) o tiene contraseña. Guárdalo como .docx, sin contraseña.")
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as package:
            entries = package.infolist()
            if len(entries) > _MAX_ENTRIES or sum(e.file_size for e in entries) > _MAX_UNCOMPRESSED:
                raise TemplateError("El archivo es demasiado grande al descomprimirlo.")
            names = [e.filename.lower() for e in entries]
            types = package.read("[Content_Types].xml").decode("utf-8", "replace")
    except (zipfile.BadZipFile, KeyError, RuntimeError, NotImplementedError) as exc:
        raise TemplateError("No es un documento de Word (.docx).") from exc
    if "macroEnabled" in types or any(n.endswith(("vbaproject.bin", "vbadata.xml")) for n in names):
        raise TemplateError("El archivo tiene macros. Guárdalo como «Documento de Word (.docx)», sin macros.")
    if "wordprocessingml.template.main+xml" in types:
        raise TemplateError("Es una plantilla de Word (.dotx). Ábrela y guárdala como «Documento de Word (.docx)».")
    if "wordprocessingml.document.main+xml" not in types:
        raise TemplateError("No es un documento de Word (.docx).")
    if any("activex" in n or ("embeddings/" in n and n.endswith(".bin")) for n in names):
        raise TemplateError("El archivo tiene objetos incrustados. Quítalos o pégalos como imagen.")


def _drop_attached_template(document) -> None:
    """Word links most documents to the .dotm they were born from, by its path on that computer."""
    settings = document.settings.element
    for element in settings.findall(qn("w:attachedTemplate")):
        settings.remove(element)
    for part in [r.target_part for r in document.part.rels.values() if r.reltype == RT.SETTINGS]:
        for r_id, rel in list(part.rels.items()):
            if rel.reltype.endswith("/attachedTemplate"):
                part.rels.pop(r_id)


def _reject_outside_content(document) -> None:
    """Nothing that would make the server read another file or address when it converts the report."""
    for part in document.part.package.iter_parts():
        for rel in part.rels.values():
            if rel.is_external and rel.reltype != RT.HYPERLINK:
                raise TemplateError("El documento enlaza imágenes o contenido de fuera. Insértalos en el propio archivo.")
            if rel.reltype.endswith("/aFChunk"):
                raise TemplateError("El documento incluye otro documento. Copia su contenido directamente en la plantilla.")
        root = _xml_of(part)
        if root is not None:
            fields = "".join(t.text or "" for t in root.iter(f"{_W}instrText"))
            fields += " ".join(s.get(qn("w:instr")) or "" for s in root.iter(f"{_W}fldSimple"))
            if _OUTSIDE_FIELDS.search(re.sub(r'"[^"]*"', "", fields)):  # not what a link's address says
                raise TemplateError("El documento tiene campos que leen otros archivos (INCLUDETEXT, LINK…). Quítalos.")


def _xml_of(part):
    element = getattr(part, "element", None)
    if element is not None:
        return element
    if not str(part.partname).endswith(".xml") or not part.blob:
        return None
    try:
        return parse_xml(part.blob)
    except etree.XMLSyntaxError:
        return None


def _normalized(name: str) -> str:
    plain = unicodedata.normalize("NFD", name.lower())
    return re.sub(r"[\s-]+", "_", "".join(c for c in plain if not unicodedata.combining(c)))


def _check_markers(document) -> set[str]:
    found: set[str] = set()
    unknown: list[str] = []
    for part in _story_parts(document):
        for p in part.element.iter(qn("w:p")):
            text = _text_of(p)
            for match in _MARKER.finditer(text):
                name = _normalized(match.group(1))
                if name in BLOCK_MARKERS:
                    alone = p.getparent() is document.element.body and text.strip() == match.group(0)
                    if not alone:
                        raise TemplateError(
                            f"{{{{{name}}}}} tiene que ir solo en su propio párrafo, fuera de tablas, "
                            "cuadros de texto, encabezados y pies de página."
                        )
                    if name in found:
                        raise TemplateError(f"{{{{{name}}}}} aparece más de una vez. Déjalo una sola vez.")
                elif name not in TEXT_MARKERS:
                    unknown.append(match.group(0))
                    continue
                found.add(name)
    if unknown:
        raise TemplateError(
            f"No reconozco {', '.join(dict.fromkeys(unknown))}. Revisa cómo está escrito en la lista de marcadores."
        )
    return found


def _has_body_markers(document) -> bool:
    return any(_MARKER.search(_text_of(p)) for p in document.element.body.iter(qn("w:p")))


def _strip_body(document) -> None:
    """Keep the last section's page setup, header and footer; remove everything written, and the
    pictures, comments and notes that came with it."""
    body = document.element.body
    last = body.get_or_add_sectPr()
    # a section without its own header or footer shows the previous one's: carry them over first
    for previous in reversed([s for s in body.iter(qn("w:sectPr")) if s is not last]):
        have = {(r.tag, r.get(qn("w:type"))) for r in last if r.tag in (qn("w:headerReference"), qn("w:footerReference"))}
        for reference in previous.findall(qn("w:headerReference")) + previous.findall(qn("w:footerReference")):
            if (reference.tag, reference.get(qn("w:type"))) not in have:
                last.insert(0, deepcopy(reference))
    for child in list(body):
        if child is not last:
            body.remove(child)

    used = set(re.findall(r'r:(?:id|embed|link|pict)="([^"]+)"', etree.tostring(body, encoding="unicode")))
    by_id = {RT.HEADER, RT.FOOTER, RT.IMAGE, RT.CHART, RT.HYPERLINK, RT.PACKAGE, RT.OLE_OBJECT}
    rels = document.part.rels
    for r_id, rel in list(rels.items()):
        kind = rel.reltype.rsplit("/", 1)[-1].lower()
        if (rel.reltype in by_id and r_id not in used) or kind.startswith(("comment", "diagram", "people", "customxml", "glossary")):
            rels.pop(r_id)
        elif rel.reltype in (RT.FOOTNOTES, RT.ENDNOTES):
            root = parse_xml(rel.target_part.blob)
            for note in list(root):
                if note.get(qn("w:type")) is None:  # the typed ones are the separator lines Word needs
                    root.remove(note)
            rel.target_part._blob = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)


# ---- drawing ----------------------------------------------------------------------------------------


def build_on_template(spec: ReportSpecification, template_path: Path, output_path: Path) -> Path:
    document = Document(str(template_path))
    _complete(document)
    has_control_data = _has_control_data(document)  # before its markers become plain values
    _fill_text_markers(document, spec)
    blocks: dict[str, Callable] = {
        "contenido": builder.draw_chapters,
        "indice": builder.draw_index,
        "control": builder.draw_document_control,
    }
    colors = _colors(document)

    def draw(steps: list[Callable], at=None) -> None:
        token = current_look.set(Look(width=_text_width(document, at), from_template=True, colors=colors))
        try:
            _draw_at(document, at, steps, spec)
        finally:
            current_look.reset(token)

    body = document.element.body
    written = any(child.tag != qn("w:sectPr") for child in body)
    if not written:  # a letterhead: the whole report goes on it
        draw([_title, _page_break, _index_title, builder.draw_index, _page_break, builder.draw_document_control, _page_break,
              builder.draw_chapters])
    else:
        places = {}
        for p in body.findall(qn("w:p")):
            marker = _MARKER.fullmatch(_text_of(p).strip())
            if marker and _normalized(marker.group(1)) in blocks:
                places[_normalized(marker.group(1))] = p
        for name, p in places.items():
            draw([blocks[name]], at=p)
        if "contenido" not in places:
            draw([_page_break, builder.draw_chapters])

    if not has_control_data:
        draw([_control_box])

    properties = document.core_properties
    properties.title, properties.author = spec.document_control.titulo, spec.document_control.autor
    properties.last_modified_by = properties.comments = properties.keywords = properties.subject = ""
    builder.update_fields_on_open(document)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    document.save(str(output_path))
    return output_path


def _story_parts(document) -> Iterator:
    """The body and every header and footer: wherever a template can have text."""
    yield document.part
    seen = set()
    for rel in document.part.rels.values():
        if rel.reltype in (RT.HEADER, RT.FOOTER) and rel.target_part.partname not in seen:
            seen.add(rel.target_part.partname)
            yield rel.target_part


def _has_control_data(document) -> bool:
    """Whether the template's own header or footer already says which form this is -- last month's
    report brings its box, others write it their way. Then a second box would only repeat it."""
    text = " ".join(_text_of(p) for part in _story_parts(document) if part is not document.part
                    for p in part.element.iter(qn("w:p")))
    return re.search(r"codigo(?!_postal)|clasificacion", _normalized(text)) is not None


def _control_box(document, spec: ReportSpecification) -> None:
    """The control box in every page's footer. A template that treats its first page apart (a cover)
    keeps that page as it is."""
    drawn = set()
    for index, section in enumerate(document.sections):
        footers = [section.footer]
        if document.settings.odd_and_even_pages_header_footer:
            footers.append(section.even_page_footer)
        for footer in footers:
            if index and footer.is_linked_to_previous:
                continue
            if footer.part.partname not in drawn:  # two sections can share one footer
                drawn.add(footer.part.partname)
                builder.draw_control_box(footer, spec)


def _texts(p) -> list:
    # the paragraph's own runs only: a text box inside it holds paragraphs of its own
    return p.xpath("./w:r/w:t | ./w:hyperlink/w:r/w:t | ./w:ins/w:r/w:t | ./w:smartTag/w:r/w:t | ./w:sdt/w:sdtContent/w:r/w:t")


def _text_of(p) -> str:
    return "".join(t.text or "" for t in _texts(p))


def _set_text(t, text: str) -> None:
    t.text = text
    t.set(qn("xml:space"), "preserve")


def _replace_span(texts: list, start: int, end: int, value: str) -> None:
    """Put `value` where characters start..end are. Word splits text into runs at will, so a marker
    can span several: the first one gets the value (and its formatting), the rest lose their piece."""
    position = 0
    for t in texts:
        text = t.text or ""
        first, last = max(start - position, 0), min(end - position, len(text))
        position += len(text)
        if first < last:
            _set_text(t, text[:first] + value + text[last:])
            value = ""


def _fill_text_markers(document, spec: ReportSpecification) -> None:
    from datetime import date

    from app.services.report.csoc_facts import spanish_date

    dc = spec.document_control
    values = {
        "empresa": spec.company,
        "periodo": builder.period_text(spec),
        "fecha_inicio": spanish_date(date.fromisoformat(spec.period.start)),
        "fecha_fin": spanish_date(date.fromisoformat(spec.period.end)),
        "titulo": dc.titulo,
        "autor": dc.autor,
        "fecha": dc.fecha_version,
        "version": f"{dc.version:02d}",
        "codigo": dc.codigo_documento,
        "clasificacion": dc.clasificacion,
    }
    logo = builder.company_logo(spec.company_logo)
    for part in _story_parts(document):
        for p in list(part.element.iter(qn("w:p"))):
            texts = _texts(p)
            # from the last to the first, so the earlier positions stay valid
            for match in reversed(list(_MARKER.finditer(_text_of(p)))):
                name = _normalized(match.group(1))
                if name == "logo":
                    _replace_span(texts, *match.span(), "" if logo else spec.company)
                    if logo:
                        Paragraph(p, SimpleNamespace(part=part)).add_run().add_picture(str(logo), width=Inches(2))
                elif name in values:
                    _replace_span(texts, *match.span(), values[name])


def _draw_at(document, marker, steps: list[Callable], spec: ReportSpecification) -> None:
    """Draw at the end of the document (the only place python-docx writes) and, when there is a
    marker, move what was drawn to where it stands."""
    body = document.element.body
    before = set(body)
    for step in steps:
        step(document, spec)
    if marker is None:
        return
    for element in [e for e in body if e not in before]:
        marker.addprevious(element)
    if marker.pPr is not None and marker.pPr.find(qn("w:sectPr")) is not None:
        for t in _texts(marker):  # this paragraph also ends a section: only its text goes away
            _set_text(t, "")
    else:
        body.remove(marker)


def _title(document, spec: ReportSpecification) -> None:
    logo = builder.company_logo(spec.company_logo)
    lines = [("Informe de Gestión", 26), ("Servicio de Monitoreo SOC", 26), (spec.company, 20), (builder.period_text(spec), 13)]
    for index, (text, size) in enumerate(lines):
        paragraph = document.add_paragraph()
        paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
        paragraph.paragraph_format.space_before = Pt({0: 150, 2: 24}.get(index, 0))
        run = paragraph.add_run()
        if index == 2 and logo:
            run.add_picture(str(logo), width=Inches(2.6))
            continue
        run.text = text
        builder._font(run, size=size, bold=index < 2, color=builder.DARK_GREEN if index < 2 else None)


def _index_title(document, spec: ReportSpecification) -> None:
    paragraph = document.add_paragraph()  # not a heading: the index does not list itself
    paragraph.paragraph_format.space_after = Pt(10)
    builder._font(paragraph.add_run("Índice"), size=20, bold=True, color=builder.DARK_GREEN)


def _page_break(document, spec: ReportSpecification) -> None:
    document.add_paragraph().add_run().add_break(WD_BREAK.PAGE)


# ---- what the drawing code needs from any document ------------------------------------------------------


def _complete(document) -> None:
    """Add what the report uses and this document may lack: page size, styles, bullets."""
    body = document.element.body
    body.get_or_add_sectPr()
    for section in document.sections:
        section.page_width = section.page_width or Inches(8.5)
        section.page_height = section.page_height or Inches(11)
        for side in ("left_margin", "right_margin", "top_margin", "bottom_margin"):
            if getattr(section, side) is None:
                setattr(section, side, Inches(1))

    accent = _accent(document)
    reference = Document()
    for name in ("Normal", "Heading 1", "Heading 2", "List Bullet", "Table Grid"):
        if name in document.styles:
            continue
        style = deepcopy(reference.styles[name].element)
        for tag in ("w:basedOn", "w:next", "w:link"):  # they name styles by ids this document may not have
            for element in style.findall(qn(tag)):
                style.remove(element)
        document.styles.element.append(style)
        if name.startswith("Heading"):
            document.styles[name].font.color.rgb = RGBColor.from_string(accent)
    _bullet_list(document, reference)


def _bullet_list(document, reference) -> None:
    """Give "List Bullet" a bullet of its own when the document's style has none."""
    p_pr = document.styles["List Bullet"].element.get_or_add_pPr()
    num_pr = p_pr.find(qn("w:numPr"))
    has_numbering = any(r.reltype == RT.NUMBERING for r in document.part.rels.values())
    if num_pr is not None and has_numbering:
        num_id = num_pr.find(qn("w:numId"))
        known = {n.get(qn("w:numId")) for n in document.part.numbering_part.element.findall(qn("w:num"))}
        if num_id is not None and num_id.get(qn("w:val")) in known:
            return
    if not has_numbering:
        source = reference.part.numbering_part
        empty = etree.fromstring(source.blob)
        for child in list(empty):
            empty.remove(child)
        part = PartFactory(source.partname, source.content_type, RT.NUMBERING, etree.tostring(empty), document.part.package)
        document.part.relate_to(part, RT.NUMBERING)
    numbering = document.part.numbering_part.element

    def next_id(tag: str, attribute: str) -> str:
        return str(max((int(e.get(qn(attribute))) for e in numbering.findall(qn(tag))), default=0) + 1)

    abstract_id, number = next_id("w:abstractNum", "w:abstractNumId"), next_id("w:num", "w:numId")
    w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    abstract = parse_xml(
        f'<w:abstractNum {w} w:abstractNumId="{abstract_id}"><w:multiLevelType w:val="hybridMultilevel"/>'
        '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/>'
        '<w:pPr><w:ind w:left="360" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>'
    )
    numbers = numbering.findall(qn("w:num"))
    if numbers:  # the schema wants every abstractNum before the first num
        numbers[0].addprevious(abstract)
    else:
        numbering.append(abstract)
    num = parse_xml(f'<w:num {w} w:numId="{number}"><w:abstractNumId w:val="{abstract_id}"/></w:num>')
    (numbers[-1].addnext if numbers else numbering.append)(num)
    if num_pr is not None:
        p_pr.remove(num_pr)
    new_num_pr = p_pr.get_or_add_numPr()
    new_num_pr.get_or_add_numId().val = int(number)


def _accent(document) -> str:
    """The document's own main color: its first heading's, else the theme's, else the built-in green."""
    candidates = []
    if "Heading 1" in document.styles:
        color = document.styles["Heading 1"].font.color
        if color is not None and color.rgb is not None:
            candidates.append(str(color.rgb))
    for rel in document.part.rels.values():
        if rel.reltype == RT.THEME:
            theme = rel.target_part.blob.decode("utf-8", "replace")
            match = re.search(r'<a:accent1>.*?(?:val|lastClr)="([0-9A-Fa-f]{6})"', theme, re.DOTALL)
            if match:
                candidates.append(match.group(1).upper())
    for color in candidates:
        channels = [int(color[i:i + 2], 16) for i in (0, 2, 4)]
        if max(channels) - min(channels) > 24:  # a hue: black or gray headings say nothing about the brand
            return readable_under_white(color)
    return _ACCENT


def _colors(document) -> dict[str, str]:
    accent = _accent(document)
    return {
        _ACCENT: accent,  # table headers
        "00532A": accent,  # cover title
        "E2EFD9": lighter(accent, 0.87),  # value cells
        "0A3D1C": darker(accent, 0.3),  # chart bars
        "00706E": accent,
        "9DC3E6": lighter(accent, 0.55),
    }


def _text_width(document, at) -> float:
    """Inches between the margins of the section where something will be drawn."""
    section = None
    sibling = at
    while sibling is not None and section is None:
        section = next(iter(sibling.iter(qn("w:sectPr"))), None)
        sibling = sibling.getnext()
    sections = document.sections
    current = next((s for s in sections if s._sectPr is section), sections[-1])
    width = current.page_width - current.left_margin - current.right_margin - (current.gutter or 0)
    return min(max(width / Inches(1), 3.0), 12.0)


# ---- a template to start from -------------------------------------------------------------------------


def example() -> bytes:
    """A small .docx with every marker in place, for the user to restyle in Word."""
    document = Document()
    document.styles["Normal"].font.name = "Calibri"
    document.styles["Normal"].font.size = Pt(11)
    section = document.sections[0]
    section.different_first_page_header_footer = True
    section.header.paragraphs[0].text = "{{empresa}}\t\t{{periodo}}"

    def line(text: str, size: float, *, before: float = 0, bold: bool = False) -> None:
        paragraph = document.add_paragraph()
        paragraph.paragraph_format.space_before = Pt(before)
        run = paragraph.add_run(text)
        run.font.size, run.bold = Pt(size), bold

    line("{{logo}}", 11, before=120)
    line("Informe de Gestión SOC", 30, before=24, bold=True)
    line("{{empresa}}", 18)
    line("{{periodo}}", 13)
    document.add_page_break()
    line("Índice", 18, bold=True)
    document.add_paragraph("{{indice}}")
    document.add_page_break()
    document.add_paragraph("{{control}}")
    document.add_page_break()
    document.add_paragraph("{{contenido}}")
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()
