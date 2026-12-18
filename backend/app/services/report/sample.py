"""A short made-up report, to check an uploaded Word template and to show how it looks.
Every name and figure is fictional and says so; it never reaches a generated report."""
from app.schemas.report_spec import (
    AlertBoxBlock,
    Cell,
    ChartBlock,
    ChartSeries,
    DocumentControl,
    KeyFinding,
    ParagraphBlock,
    ReportPeriod,
    ReportSpecification,
    Section,
    Subsection,
    TableBlock,
)

_HEADER, _VALUE = "0B5D33", "E2EFD9"


def sample_specification() -> ReportSpecification:
    def head(text: str) -> Cell:
        return Cell(text=text, fill=_HEADER, bold=True, color="FFFFFF", align="center")

    table = TableBlock(
        header_rows=[[head("Servicio"), head("Alarmas"), head("Riesgo")]],
        rows=[
            [Cell(text="SIEM"), Cell(text="12", fill=_VALUE, align="center"),
             Cell(text="Alto", fill="FF0000", color="FFFFFF", bold=True, align="center")],
            [Cell(text="Antígeno de Red"), Cell(text="30", fill=_VALUE, align="center"),
             Cell(text="Medio", fill="FFC000", color="FFFFFF", bold=True, align="center")],
        ],
    )
    chart = ChartBlock(
        chart="grouped_bar", title="Alarmas de ejemplo", categories=["SIEM", "Antígeno de Red"],
        series=[ChartSeries(name="Con respuesta", values=[10, 24], color="00706E"),
                ChartSeries(name="Sin respuesta", values=[2, 6], color="FFC000")],
    )
    alarm = AlertBoxBlock(
        alarm_number="EJEMPLO-0001",
        description="Alarma de ejemplo para ver cómo queda el recuadro de una alarma significativa.",
        risk_level="Alto",
        event_info=[("Riesgo evento", "Alto"), ("Host", "servidor-ejemplo"), ("Tipo", "Ejemplo")],
        response="Respuesta de ejemplo.",
    )
    return ReportSpecification(
        document_control=DocumentControl(
            titulo="Informe de ejemplo", autor="Vista previa de la plantilla", fecha_version="01/01/2026",
            nota="Documento de ejemplo: sus datos no son reales.",
        ),
        company="Empresa de Ejemplo",
        period=ReportPeriod(start="2026-01-01", end="2026-01-31"),
        objective="Este es un informe de ejemplo, con datos inventados, para revisar cómo se ve la plantilla.",
        services=["SIEM", "Antígeno de Red"],
        sections=[
            Section(
                number="3", title="Resumen de alarmas",
                blocks=[ParagraphBlock(text="Las tablas y los gráficos toman los estilos y el color de la plantilla."), table, chart],
                subsections=[Subsection(number="3.1", title="Alarmas significativas", blocks=[alarm])],
            )
        ],
        recommendations=[KeyFinding(statement="Recomendación de ejemplo.")],
    )
