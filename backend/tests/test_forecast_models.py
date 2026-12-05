import pytest

from app.forecast_models import compare_models, forecast_from_model, make_forecast
from app.sample_data import sample_energy_series


def test_compare_two_models_and_report_required_metrics():
    values = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21]
    result = compare_models(values)
    assert result["selected_model"] in {"moving_average", "ar1", "seasonal_naive"}
    assert {"moving_average", "ar1"}.issubset(result["metrics"])
    for metrics in result["metrics"].values():
        assert set(metrics) == {"mae", "rmse", "mape"}
        assert all(value >= 0 for value in metrics.values())


def test_forecast_clamps_horizon_and_uses_short_available_history():
    result = make_forecast([float(index) for index in range(10)], 3)
    assert len(result["predictions"]) == 3
    assert result["confidence"] is None
    assert len(make_forecast([3], 2)["predictions"]) == 2
    assert make_forecast([2, 3, 4], 2)["metrics"]
    with pytest.raises(ValueError, match="2 data point"):
        compare_models([1])
    with pytest.raises(ValueError, match="Horizon"):
        make_forecast([float(index) for index in range(10)], 721)


def test_saved_model_parameters_can_be_reloaded_for_a_new_horizon():
    trained = make_forecast([float(index) for index in range(10)], 3)
    restored = forecast_from_model(trained["model_state"], 5)
    assert restored[:3] == trained["predictions"]
    assert len(restored) == 5


def test_sample_data_is_sufficient_for_prototype_and_training():
    sample = [value for _, value in sample_energy_series("PM-001")]

    result = make_forecast(sample, 24)

    assert len(sample) == 24 * 21
    assert len(result["predictions"]) == 24
    assert {"moving_average", "ar1"}.issubset(result["metrics"])
