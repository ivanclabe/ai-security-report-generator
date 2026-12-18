"""Regression test: Anthropic's tool-calling output has intermittently
collapsed a list field into a bare string (observed twice in production
testing against real data, not reproducible on demand). ReportNarrative
tolerates it instead of failing report generation outright."""
from app.services.report.narrative import ReportNarrative


def test_recommendations_accepts_normal_list():
    narrative = ReportNarrative(recommendations=[{"statement": "r1"}, {"statement": "r2"}])
    assert [r.statement for r in narrative.recommendations] == ["r1", "r2"]


def test_recommendations_coerces_bare_string_to_single_finding():
    narrative = ReportNarrative(recommendations="Reforzar el monitoreo perimetral.")
    assert len(narrative.recommendations) == 1
    assert narrative.recommendations[0].statement == "Reforzar el monitoreo perimetral."
    assert narrative.recommendations[0].evidence is None


def test_the_model_is_asked_only_for_what_the_report_uses():
    # every field here is time and tokens on each report: add one only if the document shows it
    assert list(ReportNarrative.model_fields) == ["recommendations"]
