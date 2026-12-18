"""Pesos per dollar: Colombia's official rate (TRM), from the government's open data.

Costs are recorded in USD, as the providers charge them, and shown in pesos at today's rate. The
query carries no data of ours. Without a rate the app shows dollars: it never assumes one.
"""
import logging
import time
from datetime import datetime, timedelta, timezone

import httpx
from pydantic import BaseModel

logger = logging.getLogger(__name__)

TRM_URL = "https://www.datos.gov.co/resource/32sa-8pi3.json"
_COLOMBIA = timezone(timedelta(hours=-5))  # no daylight saving time
_RETRY_SECONDS = 15 * 60


class ExchangeRate(BaseModel):
    cop_per_usd: float
    date: str  # the day it took effect
    valid_until: str  # weekends and holidays keep the last business day's


_rate: ExchangeRate | None = None
_next_attempt = 0.0


def reset() -> None:
    global _rate, _next_attempt
    _rate, _next_attempt = None, 0.0


async def current() -> ExchangeRate | None:
    """Today's rate, asked once a day. If the service does not answer, the last one known."""
    global _rate, _next_attempt
    today = datetime.now(_COLOMBIA).date().isoformat()
    if (_rate and today <= _rate.valid_until) or time.monotonic() < _next_attempt:
        return _rate
    _next_attempt = time.monotonic() + _RETRY_SECONDS  # before waiting: others do not queue up behind it
    try:
        _rate = await _fetch(today)
    except Exception as exc:  # noqa: BLE001 - a cost in dollars is better than a page that fails
        logger.warning("No se pudo consultar la TRM: %s", type(exc).__name__)
    return _rate


async def _fetch(today: str) -> ExchangeRate:
    # tomorrow's rate is published in the afternoon: ask for the one in force today
    params = {"$where": f"vigenciadesde <= '{today}'", "$order": "vigenciadesde DESC", "$limit": "1"}
    async with httpx.AsyncClient(timeout=4) as client:
        response = await client.get(TRM_URL, params=params)
    response.raise_for_status()
    row = response.json()[0]
    rate = ExchangeRate(cop_per_usd=float(row["valor"]), date=row["vigenciadesde"][:10], valid_until=row["vigenciahasta"][:10])
    if row.get("unidad") != "COP" or rate.cop_per_usd <= 0:
        raise ValueError("unexpected rate")
    return rate
