from app.services.report.cost_estimation import cost_of_run, estimate_cost_usd


def test_estimate_cost_for_known_model():
    usage = {"claude-sonnet-5": {"input_tokens": 1_000_000, "output_tokens": 1_000_000}}
    # 1M input @ $2 + 1M output @ $10 = $12
    assert estimate_cost_usd(usage) == 12.0


def test_estimate_cost_sums_across_multiple_models():
    usage = {
        "claude-sonnet-5": {"input_tokens": 1_000_000, "output_tokens": 0},
        "claude-haiku-4-5-20251001": {"input_tokens": 1_000_000, "output_tokens": 0},
    }
    assert estimate_cost_usd(usage) == 2.0 + 1.0


def test_estimate_cost_returns_none_for_unknown_model():
    usage = {"some-future-model": {"input_tokens": 1000, "output_tokens": 1000}}
    assert estimate_cost_usd(usage) is None


def test_estimate_cost_returns_none_for_empty_usage():
    assert estimate_cost_usd({}) is None
    assert estimate_cost_usd(None) is None


def test_estimate_cost_ignores_unknown_models_but_counts_known_ones():
    usage = {
        "claude-sonnet-5": {"input_tokens": 1_000_000, "output_tokens": 0},
        "some-future-model": {"input_tokens": 1_000_000, "output_tokens": 1_000_000},
    }
    assert estimate_cost_usd(usage) == 2.0


def test_a_recorded_run_is_priced_from_its_tokens_not_from_the_old_stored_figure():
    usage = {"claude-sonnet-5": {"input_tokens": 1_000_000, "output_tokens": 0}}
    assert cost_of_run({"usage_metadata": usage, "estimated_cost_usd": 3.0}) == 2.0
    assert cost_of_run({"usage_metadata": None, "estimated_cost_usd": 3.0}) == 3.0
    assert cost_of_run({"usage_metadata": {"qwen3:8b": {"input_tokens": 10}}, "estimated_cost_usd": None}) is None
