"""Costs in pesos: the official rate, asked once a day, and never in the way of the page."""
import httpx
import pytest

from app.services import exchange_rate
from tests.conftest import auth_headers

real_fetch = exchange_rate._fetch  # conftest replaces it in every test


def _server(monkeypatch, handler):
    client = httpx.AsyncClient
    monkeypatch.setattr(exchange_rate, "_fetch", real_fetch)
    monkeypatch.setattr(exchange_rate.httpx, "AsyncClient",
                        lambda **kwargs: client(transport=httpx.MockTransport(handler), **kwargs))


async def test_reads_the_rate_in_force_today_and_keeps_it(monkeypatch):
    requests = []

    def handler(request):
        requests.append(request)
        return httpx.Response(200, json=[{"valor": "3459.43", "unidad": "COP", "vigenciadesde": "2026-12-18T00:00:00.000",
                                          "vigenciahasta": "2999-12-31T00:00:00.000"}])

    _server(monkeypatch, handler)
    rate = await exchange_rate.current()
    assert (rate.cop_per_usd, rate.date) == (3459.43, "2026-12-18")
    assert await exchange_rate.current() == rate and len(requests) == 1
    assert requests[0].url.params["$where"].startswith("vigenciadesde <= '")


@pytest.mark.parametrize("response", [
    httpx.Response(503), httpx.Response(200, json=[]), httpx.Response(200, text="<html>"),
    httpx.Response(200, json=[{"valor": "0", "unidad": "COP", "vigenciadesde": "2026-12-18", "vigenciahasta": "2026-12-18"}]),
])
async def test_without_an_answer_there_is_no_rate_and_it_does_not_insist(monkeypatch, response):
    calls = []
    _server(monkeypatch, lambda request: calls.append(1) or response)
    assert await exchange_rate.current() is None
    assert await exchange_rate.current() is None
    assert len(calls) == 1


async def test_an_old_rate_is_better_than_none_when_the_service_is_down(monkeypatch):
    old = exchange_rate.ExchangeRate(cop_per_usd=4000, date="2020-01-01", valid_until="2020-01-01")
    monkeypatch.setattr(exchange_rate, "_rate", old)
    _server(monkeypatch, lambda request: httpx.Response(503))
    assert await exchange_rate.current() == old


def test_executions_bring_the_recalculated_cost_and_the_rate(api_client, fake_supabase, trm):
    run = {"mode": "deterministic", "status": "ready", "company_id": None, "started_at": "2026-12-18T10:00:00+00:00"}
    table = fake_supabase.table("in_agent_executions")
    table.insert({**run, "id": "local", "usage_metadata": {"qwen3:8b": {"input_tokens": 10, "output_tokens": 10}}})
    body = api_client.get("/api/observability/executions", headers=auth_headers(api_client)).json()
    assert body["exchange_rate"] is None and not trm  # nothing to convert, nothing asked

    table.insert({**run, "id": "cloud", "estimated_cost_usd": 18.0,
                  "usage_metadata": {"claude-sonnet-5": {"input_tokens": 1_000_000, "output_tokens": 1_000_000}}})
    body = api_client.get("/api/observability/executions", headers=auth_headers(api_client)).json()
    assert {i["id"]: i["estimated_cost_usd"] for i in body["items"]} == {"local": None, "cloud": 12.0}
    assert all("usage_metadata" not in item for item in body["items"])
    assert body["exchange_rate"]["cop_per_usd"] == 4000
