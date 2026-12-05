import importlib.util
import math
from collections.abc import Sequence


def _validate_series(values: Sequence[float]) -> list[float]:
    result = [float(value) for value in values]
    if not result:
        raise ValueError("Minimal 1 data point diperlukan untuk training")
    if not all(math.isfinite(value) for value in result):
        raise ValueError("Data training berisi nilai yang tidak valid")
    return result


def _moving_average(values: Sequence[float], horizon: int, window: int = 24) -> list[float]:
    recent = values[-min(window, len(values)):]
    average = sum(recent) / len(recent)
    return [average] * horizon


def _autoregressive_one(values: Sequence[float], horizon: int) -> list[float]:
    pairs = list(zip(values[:-1], values[1:]))
    if not pairs:
        return [max(0.0, float(values[-1]))] * horizon
    mean_x = sum(pair[0] for pair in pairs) / len(pairs)
    mean_y = sum(pair[1] for pair in pairs) / len(pairs)
    denominator = sum((x - mean_x) ** 2 for x, _ in pairs)
    slope = (
        sum((x - mean_x) * (y - mean_y) for x, y in pairs) / denominator
        if denominator
        else 0.0
    )
    intercept = mean_y - slope * mean_x
    latest = float(values[-1])
    predictions = []
    for _ in range(horizon):
        latest = max(0.0, intercept + slope * latest)
        predictions.append(latest)
    return predictions


def _fit_autoregressive(values: Sequence[float]) -> dict[str, float]:
    pairs = list(zip(values[:-1], values[1:]))
    if not pairs:
        return {"intercept": 0.0, "slope": 1.0, "last_value": float(values[-1])}
    mean_x = sum(pair[0] for pair in pairs) / len(pairs)
    mean_y = sum(pair[1] for pair in pairs) / len(pairs)
    denominator = sum((x - mean_x) ** 2 for x, _ in pairs)
    slope = (
        sum((x - mean_x) * (y - mean_y) for x, y in pairs) / denominator
        if denominator
        else 0.0
    )
    return {
        "intercept": mean_y - slope * mean_x,
        "slope": slope,
        "last_value": float(values[-1]),
    }


def _seasonal_naive(values: Sequence[float], horizon: int, season: int = 24) -> list[float]:
    if len(values) < season:
        return _moving_average(values, horizon)
    tail = list(values[-season:])
    return [float(tail[i % season]) for i in range(horizon)]


def _optional_arima(values: Sequence[float], horizon: int) -> tuple[list[float], dict] | None:
    if importlib.util.find_spec("statsmodels") is None or len(values) < 24:
        return None
    from statsmodels.tsa.arima.model import ARIMA

    model = ARIMA(list(values), order=(1, 1, 1))
    fitted = model.fit()
    forecast = [max(0.0, float(value)) for value in fitted.forecast(steps=horizon)]
    return forecast, {"name": "arima", "parameters": {"order": [1, 1, 1], "last_value": float(values[-1])}}


def forecast_from_model(model_state: dict, horizon: int) -> list[float]:
    if not 1 <= horizon <= 720:
        raise ValueError("Horizon harus antara 1 dan 720 jam")
    name = model_state.get("name")
    parameters = model_state.get("parameters")
    if not isinstance(parameters, dict):
        raise ValueError("Parameter model tersimpan tidak valid")
    if name == "moving_average":
        average = float(parameters["average"])
        return [average] * horizon
    if name == "ar1":
        intercept = float(parameters["intercept"])
        slope = float(parameters["slope"])
        latest = float(parameters["last_value"])
        predictions = []
        for _ in range(horizon):
            latest = max(0.0, intercept + slope * latest)
            predictions.append(latest)
        return predictions
    if name == "seasonal_naive":
        season_values = [float(v) for v in parameters.get("season_values", [])]
        if not season_values:
            raise ValueError("Parameter model tersimpan tidak valid")
        return [season_values[i % len(season_values)] for i in range(horizon)]
    raise ValueError("Model tersimpan tidak dikenal")


def _metrics(actual: Sequence[float], predicted: Sequence[float]) -> dict[str, float]:
    errors = [prediction - value for value, prediction in zip(actual, predicted)]
    absolute_errors = [abs(error) for error in errors]
    nonzero = [abs(value) for value in actual if abs(value) > 1e-9]
    mape_values = [
        abs(error) / abs(value) * 100
        for value, error in zip(actual, errors)
        if abs(value) > 1e-9
    ]
    return {
        "mae": sum(absolute_errors) / len(errors),
        "rmse": math.sqrt(sum(error * error for error in errors) / len(errors)),
        "mape": sum(mape_values) / len(mape_values) if nonzero else 0.0,
    }


def compare_models(values: Sequence[float]) -> dict:
    series = _validate_series(values)
    if len(series) < 2:
        raise ValueError("Minimal 2 data point diperlukan untuk evaluasi model")
    holdout = max(1, min(len(series) - 1, math.ceil(len(series) * 0.2)))
    training, actual = series[:-holdout], series[-holdout:]
    candidates = {
        "moving_average": _moving_average(training, holdout),
        "ar1": _autoregressive_one(training, holdout),
        "seasonal_naive": _seasonal_naive(training, holdout),
    }
    arima = _optional_arima(training, holdout)
    if arima is not None:
        candidates["arima"] = arima[0]
    metrics = {name: _metrics(actual, predicted) for name, predicted in candidates.items()}
    selected = min(metrics, key=lambda model: (metrics[model]["mae"], model))
    return {"selected_model": selected, "metrics": metrics}


def make_forecast(values: Sequence[float], horizon: int) -> dict:
    if not 1 <= horizon <= 720:
        raise ValueError("Horizon harus antara 1 dan 720 jam")
    series = _validate_series(values)
    comparison = compare_models(series) if len(series) > 1 else None
    model = comparison["selected_model"] if comparison else "moving_average"
    window = min(24, len(series))
    if model == "moving_average":
        model_state = {"name": "moving_average", "parameters": {"average": sum(series[-window:]) / window}}
        predictions = forecast_from_model(model_state, horizon)
    elif model == "ar1":
        model_state = {"name": "ar1", "parameters": _fit_autoregressive(series)}
        predictions = forecast_from_model(model_state, horizon)
    elif model == "arima":
        arima = _optional_arima(series, horizon)
        if arima is None:
            model = "seasonal_naive"
            season = min(24, len(series))
            model_state = {"name": "seasonal_naive", "parameters": {"season_values": series[-season:]}}
            predictions = forecast_from_model(model_state, horizon)
        else:
            predictions, model_state = arima
    else:
        season = min(24, len(series))
        model_state = {"name": "seasonal_naive", "parameters": {"season_values": series[-season:]}}
        predictions = forecast_from_model(model_state, horizon)
    return {
        **(comparison or {"selected_model": model, "metrics": None}),
        "predictions": predictions,
        "confidence": None,
        "model_state": model_state,
    }
