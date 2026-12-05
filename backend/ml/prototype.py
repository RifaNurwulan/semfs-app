import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.forecast_models import compare_models
from app.sample_data import sample_energy_series


def main() -> None:
    sample = [value for _, value in sample_energy_series("DEMO-PM-001")]
    result = compare_models(sample)
    chosen = result["selected_model"]
    model_names = {"ar1": "ARIMA(1,0,0)", "moving_average": "Moving Average"}
    print(json.dumps({
        "sample": "21-day deterministic hourly energy series for DEMO-PM-001",
        "models": model_names,
        "holdout_metrics": result["metrics"],
        "selected_model": model_names[chosen],
        "conclusion": (
            f"{model_names[chosen]} dipilih berdasarkan MAE holdout terendah "
            f"({result['metrics'][chosen]['mae']:.3f} kWh). "
            "Hasil ini hanya prototipe; validasi ulang menggunakan data meter produksi."
        ),
    }, indent=2))


if __name__ == "__main__":
    main()
