"""Estimated USD cost from aggregated LLM token usage. Deliberately approximate: it is not billing
data. Models served on our own hardware (Ollama, vLLM) are not in the table and have no cost here.
"""
import re

# USD per 1,000,000 tokens, (input_rate, output_rate), from
# https://platform.claude.com/docs/en/about-claude/pricing as of 2026-12-18. Keyed by the model
# string the API reports in usage_metadata, without its date suffix. Haiku 5.5 costs five times more
# for prompts over 100,000 tokens; a report's is far below that.
PRICING_PER_MILLION_TOKENS: dict[str, tuple[float, float]] = {
    "claude-fable-5-2": (8.0, 40.0),
    "claude-fable-5-1": (10.0, 50.0),
    "claude-fable-5": (10.0, 50.0),
    "claude-opus-5-5": (4.0, 20.0),
    "claude-opus-5": (5.0, 25.0),
    "claude-opus-4-8": (5.0, 25.0),
    "claude-opus-4-7": (5.0, 25.0),
    "claude-opus-4-6": (5.0, 25.0),
    "claude-sonnet-5-5": (2.0, 10.0),
    "claude-sonnet-5": (2.0, 10.0),
    "claude-sonnet-4-6": (3.0, 15.0),
    "claude-haiku-5-5": (0.10, 0.50),
    "claude-haiku-4-5": (1.0, 5.0),
}
_DATE_SUFFIX = re.compile(r"-\d{8}$")


def estimate_cost_usd(usage_metadata: dict | None) -> float | None:
    """usage_metadata is the dict langchain_core.callbacks.get_usage_metadata_callback()
    produces: {model_name: {"input_tokens": int, "output_tokens": int, ...}}.
    Returns None (not a guess) if no model in the usage is in the pricing table."""
    if not usage_metadata:
        return None
    total = 0.0
    matched_any = False
    for model_name, usage in usage_metadata.items():
        rates = PRICING_PER_MILLION_TOKENS.get(_DATE_SUFFIX.sub("", model_name))
        if not rates:
            continue
        matched_any = True
        input_rate, output_rate = rates
        total += (usage.get("input_tokens", 0) / 1_000_000) * input_rate
        total += (usage.get("output_tokens", 0) / 1_000_000) * output_rate
    return round(total, 6) if matched_any else None


def cost_of_run(run: dict) -> float | None:
    """The cost of a recorded execution, from its tokens: what was stored when it ran may have used
    prices that were wrong in this table (Claude Sonnet 5 and Opus 5, until December 2026)."""
    cost = estimate_cost_usd(run.get("usage_metadata"))
    return cost if cost is not None else run.get("estimated_cost_usd")
